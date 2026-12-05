import express from 'express';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { getCollection } from './database.js';

const app = express();
const port = process.argv.length > 2 ? process.argv[2] : 4000;
const server = createServer(app);
const webSocketServer = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
const heartbeatInterval = setInterval(() => {
  for (const socket of webSocketServer.clients) {
    if (socket.readyState !== WebSocket.OPEN) continue;
    if (socket.isAlive === false) {
      socket.terminate();
      continue;
    }
    socket.isAlive = false;
    socket.ping();
  }
}, 30000);
heartbeatInterval.unref();
const activeConnections = new Map();
const authenticatedConnections = new Set();
const deckRooms = new Map();
const publicDirectory = resolve('public');

app.use(express.json());

function userIsOnline(username) {
  return activeConnections.has(username.toLowerCase());
}

function removeConnection(socket) {
  if (!socket.username) return;
  const username = socket.username.toLowerCase();
  for (const deckId of socket.joinedDeckIds || []) leaveDeck(socket, deckId);
  const connections = activeConnections.get(username);
  connections?.delete(socket);
  authenticatedConnections.delete(socket);
  socket.username = null;
  socket.sessionToken = null;
  if (connections && !connections.size) activeConnections.delete(username);
  notifyPresenceChanges();
}

async function broadcastPresence() {
  const users = await getCollection('users');
  await Promise.all([...authenticatedConnections].map(async (socket) => {
    if (socket.readyState !== WebSocket.OPEN) return;
    const user = await users.findOne(
      { usernameLower: socket.username.toLowerCase() },
      { projection: { friends: 1 } },
    );
    const onlineFriends = (user?.friends || []).filter(userIsOnline);
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'presence', onlineFriends }));
    }
  }));
}

function notifyPresenceChanges() {
  broadcastPresence().catch((error) => {
    console.error('Unable to broadcast friend presence:', error);
  });
}

function sendSocketMessage(socket, message) {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function leaveDeck(socket, deckId) {
  const room = deckRooms.get(deckId);
  room?.delete(socket);
  socket.joinedDeckIds?.delete(deckId);
  if (room && !room.size) deckRooms.delete(deckId);
}

function deckRoomMessage(deckId, deck, message) {
  for (const socket of deckRooms.get(deckId) || []) {
    sendSocketMessage(socket, { ...message, deck: deckView(deck, socket.username) });
  }
}

function closeDeckRoom(deckId, message) {
  for (const socket of deckRooms.get(deckId) || []) {
    leaveDeck(socket, deckId);
    sendSocketMessage(socket, { type: 'deck:error', deckId, message });
  }
}

function notifyUser(username, message) {
  for (const socket of activeConnections.get(username.toLowerCase()) || []) {
    sendSocketMessage(socket, message);
  }
}

function notifyDeckUsers(deck) {
  const usernames = new Set([
    deck.username,
    ...(deck.collaborators || []).map(({ username }) => username),
  ].filter((username) => typeof username === 'string').map((username) => username.toLowerCase()));
  for (const username of usernames) {
    notifyUser(username, { type: 'decks:refresh' });
  }
}

function revokeDeckRoomAccess(deckId, username) {
  const usernameLower = username.toLowerCase();
  for (const socket of deckRooms.get(deckId) || []) {
    if (socket.username.toLowerCase() !== usernameLower) continue;
    leaveDeck(socket, deckId);
    sendSocketMessage(socket, {
      type: 'deck:error',
      deckId,
      message: 'Your access to this deck was removed.',
    });
  }
}

function deckView(deck, username) {
  return {
    id: deck.id,
    name: deck.name,
    cards: deck.cards,
    owner: deck.username,
    permission: deck.usernameLower === username.toLowerCase() ? 'owner' : 'edit',
    collaborators: (deck.collaborators || []).map(({ username: collaborator, permission }) => ({
      username: collaborator,
      permission: permission || 'edit',
    })),
    revision: Number.isInteger(deck.revision) ? deck.revision : 0,
  };
}

function accessibleDeckQuery(deckId, username) {
  const usernameLower = username.toLowerCase();
  return {
    id: deckId,
    $or: [
      { usernameLower },
      { 'collaborators.usernameLower': usernameLower },
    ],
  };
}

function deckRevisionFilter(deck) {
  return Number.isInteger(deck.revision) ? { revision: deck.revision } : { revision: { $exists: false } };
}

async function authenticateSocket(socket, message) {
  if (message?.type !== 'authenticate' || typeof message.token !== 'string' || !message.token) {
    sendSocketMessage(socket, { type: 'error', message: 'Authentication is required.' });
    socket.close(1008, 'Authentication required');
    return;
  }

  const sessions = await getCollection('sessions');
  const session = await sessions.findOne({ token: message.token });
  if (!session?.username) {
    sendSocketMessage(socket, { type: 'error', message: 'Your session has expired.' });
    socket.close(1008, 'Invalid session');
    return;
  }

  clearTimeout(socket.authenticationTimeout);
  socket.username = session.username;
  socket.sessionToken = message.token;
  socket.joinedDeckIds = new Set();
  const usernameKey = session.username.toLowerCase();
  const connections = activeConnections.get(usernameKey) || new Set();
  connections.add(socket);
  activeConnections.set(usernameKey, connections);
  authenticatedConnections.add(socket);
  sendSocketMessage(socket, { type: 'authenticated' });
  notifyPresenceChanges();
}

async function handleDeckSocketMessage(socket, message) {
  const deckId = typeof message.deckId === 'string' ? message.deckId.trim() : '';
  if (message.type === 'deck:leave') {
    leaveDeck(socket, deckId);
    return;
  }
  if (message.type === 'deck:join') {
    if (!deckId || deckId.length > 128) {
      sendSocketMessage(socket, { type: 'deck:error', message: 'A valid deck ID is required.' });
      return;
    }
    const decks = await getCollection('decks');
    const deck = await decks.findOne(accessibleDeckQuery(deckId, socket.username));
    if (!deck) {
      sendSocketMessage(socket, { type: 'deck:error', deckId, message: 'You do not have access to this deck.' });
      return;
    }
    const room = deckRooms.get(deckId) || new Set();
    room.add(socket);
    deckRooms.set(deckId, room);
    socket.joinedDeckIds.add(deckId);
    sendSocketMessage(socket, { type: 'deck:snapshot', deck: deckView(deck, socket.username) });
    return;
  }
  if (message.type !== 'deck:save') {
    sendSocketMessage(socket, { type: 'deck:error', deckId, message: 'Unknown deck action.' });
    return;
  }
  if (!deckId || !socket.joinedDeckIds.has(deckId)) {
    sendSocketMessage(socket, { type: 'deck:error', deckId, message: 'Join this deck before editing it.' });
    return;
  }
  if (typeof message.operationId !== 'string' || message.operationId.length > 100 || !Number.isInteger(message.baseRevision)) {
    sendSocketMessage(socket, { type: 'deck:error', deckId, message: 'The deck update is invalid.' });
    return;
  }
  const validationError = validateDeck(message.deck);
  if (validationError) {
    sendSocketMessage(socket, { type: 'deck:error', deckId, message: validationError });
    return;
  }

  const decks = await getCollection('decks');
  const currentDeck = await decks.findOne(accessibleDeckQuery(deckId, socket.username));
  if (!currentDeck) {
    leaveDeck(socket, deckId);
    sendSocketMessage(socket, { type: 'deck:error', deckId, message: 'Your access to this deck was removed.' });
    return;
  }
  const currentRevision = Number.isInteger(currentDeck.revision) ? currentDeck.revision : 0;
  if (message.baseRevision !== currentRevision) {
    sendSocketMessage(socket, {
      type: 'deck:conflict',
      deck: deckView(currentDeck, socket.username),
    });
    return;
  }

  const updatedDeck = {
    name: message.deck.name.trim(),
    cards: message.deck.cards.map((card) => ({
      name: card.name.trim(),
      count: card.count,
      ...(typeof card.type === 'string' ? { type: card.type } : {}),
      ...(typeof card.mana === 'number' ? { mana: card.mana } : {}),
      ...(typeof card.color === 'string' ? { color: card.color } : {}),
    })),
  };
  const result = await decks.updateOne(
    {
      id: deckId,
      usernameLower: currentDeck.usernameLower,
      ...deckRevisionFilter(currentDeck),
    },
    { $set: { ...updatedDeck, updatedAt: new Date(), revision: currentRevision + 1 } },
  );
  if (!result.matchedCount) {
    const latestDeck = await decks.findOne(accessibleDeckQuery(deckId, socket.username));
    if (latestDeck) {
      sendSocketMessage(socket, { type: 'deck:conflict', deck: deckView(latestDeck, socket.username) });
    } else {
      leaveDeck(socket, deckId);
      sendSocketMessage(socket, { type: 'deck:error', deckId, message: 'Your access to this deck was removed.' });
    }
    return;
  }

  const savedDeck = { ...currentDeck, ...updatedDeck, revision: currentRevision + 1 };
  deckRoomMessage(deckId, savedDeck, {
    type: 'deck:updated',
    actor: socket.username,
    operationId: message.operationId,
  });
  notifyDeckUsers(savedDeck);
}

webSocketServer.on('connection', (socket) => {
  socket.isAlive = true;
  socket.on('pong', () => {
    socket.isAlive = true;
  });

  socket.authenticationTimeout = setTimeout(() => {
    if (!socket.username) socket.close(1008, 'Authentication required');
  }, 5000);

  socket.on('message', (rawMessage) => {
    let message;
    try {
      message = JSON.parse(rawMessage.toString());
    } catch {
      socket.close(1008, 'Invalid message');
      return;
    }
    if (!message || typeof message !== 'object' || Array.isArray(message)) {
      socket.close(1008, 'Invalid message');
      return;
    }
    const handleMessage = socket.username
      ? handleDeckSocketMessage(socket, message)
      : authenticateSocket(socket, message);
    handleMessage.catch((error) => {
      console.error('Unable to process WebSocket message:', error);
      sendSocketMessage(socket, {
        type: socket.username ? 'deck:error' : 'error',
        deckId: message.deckId,
        message: 'Unable to process the request.',
      });
    });
  });

  socket.on('error', (error) => {
    console.error('WebSocket connection error:', error);
  });

  socket.on('close', () => {
    clearTimeout(socket.authenticationTimeout);
    removeConnection(socket);
  });
});

server.on('upgrade', (request, socket, head) => {
  if (new URL(request.url, 'http://localhost').pathname !== '/ws') {
    socket.destroy();
    return;
  }
  webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
    webSocketServer.emit('connection', webSocket, request);
  });
});

function validateUsername(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_]{3,24}$/.test(value.trim());
}

function validatePassword(value) {
  return typeof value === 'string' && value.length >= 8 && value.length <= 128;
}

function validateDeck(value) {
  if (!value || typeof value !== 'object' || typeof value.name !== 'string' || value.name.trim().length < 1 || value.name.trim().length > 80) {
    return 'Deck name must be between 1 and 80 characters.';
  }
  if (!Array.isArray(value.cards) || value.cards.length > 500) {
    return 'A deck must contain a valid card list.';
  }
  if (value.cards.some((card) => !card || typeof card.name !== 'string' || card.name.trim().length < 1 || card.name.trim().length > 120 || !Number.isInteger(card.count) || card.count < 1 || card.count > 99)) {
    return 'Each card must have a name and an integer count from 1 to 99.';
  }
  return null;
}

async function proxyScryfall(path, response) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const scryfallResponse = await fetch(`https://api.scryfall.com${path}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'PDFDecks/1.0' },
      });
      const body = await scryfallResponse.text();
      if (scryfallResponse.ok || (scryfallResponse.status < 500 && scryfallResponse.status !== 429) || attempt === 2) {
        response.status(scryfallResponse.status);
        response.type('application/json').send(body);
        return;
      }
    } catch (error) {
      if (attempt === 2) {
        response.status(502).json({ error: 'Scryfall is currently unavailable.' });
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
  }
}

app.get('/api/cards/search', (request, response) => {
  const query = typeof request.query.q === 'string' ? request.query.q.trim() : '';
  if (query.length < 2) {
    response.status(400).json({ error: 'A search query of at least two characters is required.' });
    return;
  }
  proxyScryfall(`/cards/autocomplete?q=${encodeURIComponent(query)}`, response);
});

app.get('/api/cards/named', (request, response) => {
  const name = typeof request.query.exact === 'string' ? request.query.exact.trim() : '';
  if (!name) {
    response.status(400).json({ error: 'A card name is required.' });
    return;
  }
  proxyScryfall(`/cards/named?exact=${encodeURIComponent(name)}`, response);
});

app.post('/api/cards/collection', async (request, response) => {
  const names = Array.isArray(request.body?.names)
    ? [...new Set(request.body.names.filter((name) => typeof name === 'string').map((name) => name.trim()).filter(Boolean))]
    : [];
  if (!names.length || names.length > 75) {
    response.status(400).json({ error: 'Between one and 75 card names are required.' });
    return;
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const scryfallResponse = await fetch('https://api.scryfall.com/cards/collection', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': 'PDFDecks/1.0',
        },
        body: JSON.stringify({ identifiers: names.map((name) => ({ name })) }),
      });
      const body = await scryfallResponse.text();
      if (scryfallResponse.ok || (scryfallResponse.status < 500 && scryfallResponse.status !== 429) || attempt === 2) {
        response.status(scryfallResponse.status).type('application/json').send(body);
        return;
      }
    } catch (error) {
      if (attempt === 2) {
        response.status(502).json({ error: 'Scryfall is currently unavailable.' });
        return;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
  }
});

function getToken(request) {
  const authorization = request.get('authorization') || '';
  return authorization.startsWith('Bearer ') ? authorization.slice(7) : null;
}

async function requireAuth(request, response, next) {
  const token = getToken(request);
  if (!token) {
    response.status(401).json({ error: 'A valid auth token is required.' });
    return;
  }
  const sessions = await getCollection('sessions');
  const session = await sessions.findOne({ token });
  const username = session?.username || null;
  if (!username) {
    response.status(401).json({ error: 'A valid auth token is required.' });
    return;
  }
  request.username = username;
  next();
}

app.post('/api/auth/register', async (request, response) => {
  const username = typeof request.body.username === 'string' ? request.body.username.trim() : '';
  const password = typeof request.body.password === 'string' ? request.body.password : '';
  if (!validateUsername(username)) {
    response.status(400).json({ error: 'Username must be 3-24 characters using only letters, numbers, or underscores.' });
    return;
  }
  if (!validatePassword(password)) {
    response.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    return;
  }
  const users = await getCollection('users');
  if (await users.findOne({ usernameLower: username.toLowerCase() })) {
    response.status(409).json({ error: 'That username is already registered.' });
    return;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  await users.insertOne({
    username,
    usernameLower: username.toLowerCase(),
    passwordHash,
    friends: [],
    incomingFriendRequests: [],
    outgoingFriendRequests: [],
    createdAt: new Date(),
  });
  response.status(201).json({ message: 'Account created.' });
});

app.post('/api/auth/login', async (request, response) => {
  const username = typeof request.body.username === 'string' ? request.body.username.trim() : '';
  const password = typeof request.body.password === 'string' ? request.body.password : '';
  if (!validateUsername(username) || !validatePassword(password)) {
    response.status(400).json({ error: 'Enter a valid username and password.' });
    return;
  }
  const users = await getCollection('users');
  const user = await users.findOne({ usernameLower: username.toLowerCase() });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    response.status(401).json({ error: 'Invalid username or password.' });
    return;
  }
  const token = randomUUID();
  const sessions = await getCollection('sessions');
  await sessions.insertOne({ token, username: user.username, createdAt: new Date() });
  response.json({ token, username: user.username });
});

app.post('/api/auth/logout', requireAuth, async (request, response) => {
  const token = getToken(request);
  const sessions = await getCollection('sessions');
  await sessions.deleteOne({ token });
  for (const socket of activeConnections.get(request.username.toLowerCase()) || []) {
    if (socket.sessionToken !== token) continue;
    removeConnection(socket);
    socket.close(4001, 'Logged out');
  }
  response.status(204).end();
});

app.get('/api/me', requireAuth, (request, response) => {
  response.json({ username: request.username });
});

app.get('/api/decks', requireAuth, async (request, response) => {
  const deckCollection = await getCollection('decks');
  const savedDecks = await deckCollection
    .find({
      $or: [
        { usernameLower: request.username.toLowerCase() },
        { 'collaborators.usernameLower': request.username.toLowerCase() },
      ],
    })
    .sort({ updatedAt: -1 })
    .toArray();
  response.json({
    username: request.username,
    decks: savedDecks.map((deck) => deckView(deck, request.username)),
  });
});

app.post('/api/decks', requireAuth, async (request, response) => {
  const validationError = validateDeck(request.body);
  if (validationError) {
    response.status(400).json({ error: validationError });
    return;
  }
  const deck = {
    id: typeof request.body.id === 'string' && request.body.id.trim() ? request.body.id : randomUUID(),
    name: request.body.name.trim(),
    cards: request.body.cards.map((card) => ({
      name: card.name.trim(),
      count: card.count,
      ...(typeof card.type === 'string' ? { type: card.type } : {}),
      ...(typeof card.mana === 'number' ? { mana: card.mana } : {}),
      ...(typeof card.color === 'string' ? { color: card.color } : {}),
    })),
  };
  const deckCollection = await getCollection('decks');
  const existingDeck = await deckCollection.findOne({ id: deck.id });
  if (existingDeck && existingDeck.usernameLower !== request.username.toLowerCase()) {
    response.status(403).json({ error: 'Only the deck owner can save this deck through this endpoint.' });
    return;
  }
  const revision = existingDeck && Number.isInteger(existingDeck.revision) ? existingDeck.revision + 1 : existingDeck ? 1 : 0;
  await deckCollection.updateOne(
    { usernameLower: request.username.toLowerCase(), id: deck.id },
    {
      $set: {
        username: request.username,
        usernameLower: request.username.toLowerCase(),
        id: deck.id,
        name: deck.name,
        cards: deck.cards,
        revision,
        updatedAt: new Date(),
      },
      $setOnInsert: { createdAt: new Date(), collaborators: [] },
    },
    { upsert: true },
  );
  response.status(201).json(deckView({
    ...existingDeck,
    ...deck,
    username: request.username,
    usernameLower: request.username.toLowerCase(),
    revision,
  }, request.username));
});

app.get('/api/decks/:id/collaborators', requireAuth, async (request, response) => {
  const decks = await getCollection('decks');
  const deck = await decks.findOne({
    id: request.params.id,
    usernameLower: request.username.toLowerCase(),
  });
  if (!deck) {
    response.status(404).json({ error: 'Deck not found or you are not the owner.' });
    return;
  }
  response.json({ collaborators: (deck.collaborators || []).map(({ username, permission }) => ({ username, permission: permission || 'edit' })) });
});

app.post('/api/decks/:id/collaborators', requireAuth, async (request, response) => {
  const friendName = typeof request.body.username === 'string' ? request.body.username.trim() : '';
  if (!validateUsername(friendName)) {
    response.status(400).json({ error: 'A valid friend username is required.' });
    return;
  }
  if (friendName.toLowerCase() === request.username.toLowerCase()) {
    response.status(400).json({ error: 'You already own this deck.' });
    return;
  }

  const decks = await getCollection('decks');
  const deck = await decks.findOne({
    id: request.params.id,
    usernameLower: request.username.toLowerCase(),
  });
  if (!deck) {
    response.status(404).json({ error: 'Deck not found or you are not the owner.' });
    return;
  }
  const users = await getCollection('users');
  const owner = await users.findOne({ usernameLower: request.username.toLowerCase() });
  const friend = await users.findOne({ usernameLower: friendName.toLowerCase() });
  if (!friend || !(owner?.friends || []).some((username) => username.toLowerCase() === friend.usernameLower)) {
    response.status(403).json({ error: 'You can only share decks with an existing friend.' });
    return;
  }

  await decks.updateOne(
    { id: deck.id, usernameLower: request.username.toLowerCase() },
    {
      $addToSet: {
        collaborators: {
          username: friend.username,
          usernameLower: friend.usernameLower,
          permission: 'edit',
        },
      },
      $set: { updatedAt: new Date() },
      $inc: { revision: 1 },
    },
  );
  const updatedDeck = await decks.findOne({ id: deck.id, usernameLower: request.username.toLowerCase() });
  deckRoomMessage(deck.id, updatedDeck, { type: 'deck:updated', actor: request.username });
  notifyUser(friend.usernameLower, { type: 'decks:refresh' });
  response.status(200).json({ collaborators: (updatedDeck.collaborators || []).map(({ username, permission }) => ({ username, permission: permission || 'edit' })) });
});

app.delete('/api/decks/:id/collaborators/:username', requireAuth, async (request, response) => {
  const collaboratorName = request.params.username;
  if (!validateUsername(collaboratorName)) {
    response.status(400).json({ error: 'A valid collaborator username is required.' });
    return;
  }
  const decks = await getCollection('decks');
  const deck = await decks.findOne({
    id: request.params.id,
    usernameLower: request.username.toLowerCase(),
  });
  if (!deck) {
    response.status(404).json({ error: 'Deck not found or you are not the owner.' });
    return;
  }
  await decks.updateOne(
    { id: deck.id, usernameLower: request.username.toLowerCase() },
    {
      $pull: { collaborators: { usernameLower: collaboratorName.toLowerCase() } },
      $set: { updatedAt: new Date() },
      $inc: { revision: 1 },
    },
  );
  const updatedDeck = await decks.findOne({ id: deck.id, usernameLower: request.username.toLowerCase() });
  revokeDeckRoomAccess(deck.id, collaboratorName);
  deckRoomMessage(deck.id, updatedDeck, { type: 'deck:updated', actor: request.username });
  notifyUser(collaboratorName, { type: 'decks:refresh' });
  response.json({ collaborators: (updatedDeck.collaborators || []).map(({ username, permission }) => ({ username, permission: permission || 'edit' })) });
});

app.delete('/api/decks/:id', requireAuth, async (request, response) => {
  const deckCollection = await getCollection('decks');
  const usernameLower = request.username.toLowerCase();
  const deck = await deckCollection.findOne({
    usernameLower,
    id: request.params.id,
  });
  if (!deck) {
    response.status(404).json({ error: 'Deck not found.' });
    return;
  }
  const result = await deckCollection.deleteOne({
    usernameLower,
    id: request.params.id,
  });
  if (!result.deletedCount) {
    response.status(404).json({ error: 'Deck not found.' });
    return;
  }
  closeDeckRoom(deck.id, 'This deck was deleted.');
  for (const collaborator of deck.collaborators || []) {
    notifyUser(collaborator.usernameLower, { type: 'decks:refresh' });
  }
  response.status(204).end();
});

app.post('/api/decks/validate', requireAuth, (request, response) => {
  const validationError = validateDeck(request.body);
  if (validationError) {
    response.status(400).json({ error: validationError });
    return;
  }
  const totalCards = request.body.cards.reduce((total, card) => total + card.count, 0);
  response.json({ valid: true, totalCards });
});

app.post('/api/decks/stats', requireAuth, (request, response) => {
  const validationError = validateDeck(request.body);
  if (validationError) {
    response.status(400).json({ error: validationError });
    return;
  }
  const totalCards = request.body.cards.reduce((total, card) => total + card.count, 0);
  response.json({ totalCards, uniqueCards: request.body.cards.length });
});

app.get('/api/friends', requireAuth, async (request, response) => {
  const users = await getCollection('users');
  const user = await users.findOne({ usernameLower: request.username.toLowerCase() });
  response.json({
    friends: (user?.friends || []).map((username) => ({ name: username, status: userIsOnline(username) ? 'online' : 'offline' })),
    incomingRequests: user?.incomingFriendRequests || [],
    outgoingRequests: user?.outgoingFriendRequests || [],
  });
});

app.post('/api/friends', requireAuth, async (request, response) => {
  const friendName = typeof request.body.username === 'string' ? request.body.username.trim() : '';
  if (!validateUsername(friendName)) {
    response.status(400).json({ error: 'Friend usernames must be 3-24 characters using only letters, numbers, or underscores.' });
    return;
  }
  const users = await getCollection('users');
  const friend = await users.findOne({ usernameLower: friendName.toLowerCase() });
  if (!friend) {
    response.status(404).json({ error: 'That player does not exist.' });
    return;
  }
  if (friend.username.toLowerCase() === request.username.toLowerCase()) {
    response.status(400).json({ error: 'You cannot add yourself as a friend.' });
    return;
  }
  const user = await users.findOne({ usernameLower: request.username.toLowerCase() });
  const userFriends = user?.friends || [];
  if (userFriends.includes(friend.username)) {
    response.status(409).json({ error: 'That player is already your friend.' });
    return;
  }
  const incomingRequests = user?.incomingFriendRequests || [];
  const outgoingRequests = user?.outgoingFriendRequests || [];
  if (incomingRequests.includes(friend.username)) {
    response.status(409).json({ error: 'This player has already sent you a friend request.' });
    return;
  }
  if (outgoingRequests.includes(friend.username)) {
    response.status(409).json({ error: 'A friend request is already pending.' });
    return;
  }
  await users.updateOne(
    { usernameLower: request.username.toLowerCase() },
    { $addToSet: { outgoingFriendRequests: friend.username } },
  );
  await users.updateOne(
    { usernameLower: friend.username.toLowerCase() },
    { $addToSet: { incomingFriendRequests: request.username } },
  );
  response.status(201).json({ name: friend.username, status: 'pending' });
});

app.post('/api/friends/respond', requireAuth, async (request, response) => {
  const requesterName = typeof request.body.username === 'string' ? request.body.username.trim() : '';
  const action = request.body.action;
  if (!validateUsername(requesterName) || !['accept', 'deny'].includes(action)) {
    response.status(400).json({ error: 'A valid username and friend request action are required.' });
    return;
  }
  const users = await getCollection('users');
  const user = await users.findOne({ usernameLower: request.username.toLowerCase() });
  if (!(user?.incomingFriendRequests || []).includes(requesterName)) {
    response.status(404).json({ error: 'That friend request was not found.' });
    return;
  }
  const requester = await users.findOne({ usernameLower: requesterName.toLowerCase() });
  if (!requester) {
    response.status(404).json({ error: 'That player does not exist.' });
    return;
  }
  await users.updateOne(
    { usernameLower: request.username.toLowerCase() },
    {
      $pull: { incomingFriendRequests: requester.username },
      ...(action === 'accept' ? { $addToSet: { friends: requester.username } } : {}),
    },
  );
  await users.updateOne(
    { usernameLower: requester.username.toLowerCase() },
    {
      $pull: { outgoingFriendRequests: request.username },
      ...(action === 'accept' ? { $addToSet: { friends: request.username } } : {}),
    },
  );
  if (action === 'accept') notifyPresenceChanges();
  response.json({ action, username: requester.username });
});

app.delete('/api/friends/:username', requireAuth, async (request, response) => {
  const friendName = request.params.username;
  if (!validateUsername(friendName)) {
    response.status(400).json({ error: 'A valid friend username is required.' });
    return;
  }
  const users = await getCollection('users');
  const friend = await users.findOne({ usernameLower: friendName.toLowerCase() });
  if (!friend) {
    response.status(404).json({ error: 'That player does not exist.' });
    return;
  }
  await users.updateOne(
    { usernameLower: request.username.toLowerCase() },
    { $pull: { friends: friend.username, incomingFriendRequests: friend.username, outgoingFriendRequests: friend.username } },
  );
  await users.updateOne(
    { usernameLower: friend.username.toLowerCase() },
    { $pull: { friends: request.username, incomingFriendRequests: request.username, outgoingFriendRequests: request.username } },
  );
  notifyPresenceChanges();
  response.status(204).end();
});

app.get('/api/public-decks', async (request, response) => {
  const publishedDecks = await getCollection('publishedDecks');
  const deckRows = await publishedDecks.find({}).sort({ date: -1 }).toArray();
  response.json({
    decks: deckRows.map(({ id, name, author, date, cards }) => ({ id, name, author, date, cards })),
  });
});

app.post('/api/public-decks', requireAuth, async (request, response) => {
  const validationError = validateDeck(request.body);
  if (validationError) {
    response.status(400).json({ error: validationError });
    return;
  }
  const deck = {
    id: typeof request.body.id === 'string' && request.body.id.trim() ? request.body.id : randomUUID(),
    name: request.body.name.trim(),
    author: request.username,
    date: new Date().toISOString(),
    cards: request.body.cards.map((card) => ({
      name: card.name.trim(),
      count: card.count,
    })),
  };
  const publishedDecks = await getCollection('publishedDecks');
  await publishedDecks.updateOne(
    { id: deck.id },
    { $set: deck },
    { upsert: true },
  );
  response.status(201).json(deck);
});

app.get('/api/public-deck-views', async (request, response) => {
  const views = await getCollection('deckViewCounts');
  const counts = await views.find({}).toArray();
  response.json({
    counts: Object.fromEntries(counts.map((item) => [item.deckName, item.count])),
  });
});

app.post('/api/public-deck-views/:name', async (request, response) => {
  const deckName = request.params.name;
  const views = await getCollection('deckViewCounts');
  await views.updateOne(
    { deckName },
    { $inc: { count: 1 }, $set: { updatedAt: new Date() } },
    { upsert: true },
  );
  const result = await views.findOne({ deckName });
  response.json({ deckName, count: result?.count || 1 });
});

app.use(express.static(publicDirectory));

app.use((request, response) => {
  if (request.method === 'GET' && request.accepts('html') && request.path !== '/api' && !request.path.startsWith('/api/')) {
    response.sendFile('index.html', { root: publicDirectory });
    return;
  }
  response.status(404).json({ error: 'Route not found.' });
});

server.listen(port, () => {
  console.log(`Listening on port ${port}`);
});
