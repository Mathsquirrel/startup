import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import './builder.css';
import { Layout } from '../src/components/SiteLayout.jsx';
import useScryfallCards from '../src/hooks/useScryfallCards.js';
import useScryfallSearch from '../src/hooks/useScryfallSearch.js';
import { getAuthToken, validateDeck } from '../src/api.js';
import { cardPool, getDeckStats, useDecks } from '../src/context/DeckContext.jsx';

function countCards(cards, name) {
  return cards.find((card) => card.name === name)?.count || 0;
}

export default function BuilderPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const { getDeck, saveDeck, syncDeck, loading: decksLoading, error: decksError, reloadDecks } = useDecks();
  const deckId = params.get('deckId');
  const existingDeck = deckId ? getDeck(deckId) : null;
  const [deck, setDeck] = useState(() => existingDeck || location.state?.deck || { id: `deck-${Date.now()}`, name: 'Untitled deck', cards: [] });
  const [collaborationStatus, setCollaborationStatus] = useState('idle');
  const [remoteDeck, setRemoteDeck] = useState(null);
  const [savingSharedDeck, setSavingSharedDeck] = useState(false);
  const socketRef = useRef(null);
  const revisionRef = useRef(existingDeck?.revision || 0);
  const dirtyRef = useRef(false);
  const pendingOperationRef = useRef(null);
  const [search, setSearch] = useState('');
  const [mana, setMana] = useState('none');
  const [color, setColor] = useState('all');
  const [type, setType] = useState('all');
  const [notice, setNotice] = useState('');
  const [selectedCard, setSelectedCard] = useState(null);
  const [menuPlacement, setMenuPlacement] = useState('same');
  const [availableCards, setAvailableCards] = useState(cardPool);
  const { suggestions, loading: suggestionsLoading } = useScryfallSearch(search);
  const cards = useScryfallCards([...availableCards.map((card) => card.name), ...deck.cards.map((card) => card.name)]);

  const cardsForDisplay = useMemo(() => {
    const knownCards = new Map(availableCards.map((card) => [card.name, card]));
    deck.cards.forEach((deckCard) => {
      if (!knownCards.has(deckCard.name)) knownCards.set(deckCard.name, deckCard);
    });
    return [...knownCards.values()];
  }, [availableCards, deck.cards]);

  const getCardType = (card) => {
    if (card.type) return card.type;
    const typeLine = cards[card.name]?.type_line || '';
    return typeLine.includes('Land') ? 'land'
      : typeLine.includes('Creature') ? 'creature'
        : typeLine.includes('Instant') ? 'instant'
          : typeLine.includes('Sorcery') ? 'sorcery'
            : typeLine.includes('Artifact') ? 'artifact'
              : typeLine.includes('Enchantment') ? 'enchantment' : null;
  };

  useEffect(() => {
    if (!params.has('fromDecks')) navigate('/personal-decks', { replace: true });
  }, [navigate, params]);

  useEffect(() => {
    if (existingDeck) {
      setDeck(existingDeck);
      revisionRef.current = existingDeck.revision || 0;
    } else if (!deckId) {
      setDeck(location.state?.deck || { id: `deck-${Date.now()}`, name: 'Untitled deck', cards: [] });
    }
  }, [existingDeck, deckId, location.state?.deck]);

  useEffect(() => {
    const token = getAuthToken();
    if (!deckId || !token) {
      setCollaborationStatus(deckId ? 'unauthenticated' : 'idle');
      return undefined;
    }

    let active = true;
    let reconnectEnabled = true;
    let retryAttempt = 0;
    let retryTimer;

    const connect = () => {
      if (!active) return;
      setCollaborationStatus(retryAttempt ? 'reconnecting' : 'connecting');
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
      socketRef.current = socket;
      socket.addEventListener('open', () => {
        if (!active) {
          socket.close();
          return;
        }
        socket.send(JSON.stringify({ type: 'authenticate', token }));
      });
      socket.addEventListener('message', (event) => {
        if (!active) return;
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          setCollaborationStatus('unavailable');
          return;
        }
        if (message.type === 'authenticated') {
          socket.send(JSON.stringify({ type: 'deck:join', deckId }));
        } else if (message.type === 'deck:snapshot' || message.type === 'deck:updated') {
          const sharedDeck = message.deck;
          revisionRef.current = sharedDeck.revision;
          syncDeck(sharedDeck);
          setCollaborationStatus('connected');
          if (message.operationId && message.operationId === pendingOperationRef.current) {
            pendingOperationRef.current = null;
            dirtyRef.current = false;
            setSavingSharedDeck(false);
            setDeck(sharedDeck);
            setRemoteDeck(null);
            setNotice('Saved and shared with collaborators.');
          } else if (dirtyRef.current) {
            setRemoteDeck(sharedDeck);
            setNotice('A collaborator saved a newer version. Your local edits are still unsaved.');
          } else {
            setDeck(sharedDeck);
            setRemoteDeck(null);
            if (message.type === 'deck:updated') setNotice(`${message.actor} updated this deck.`);
          }
          if (message.type === 'deck:snapshot' && pendingOperationRef.current) {
            pendingOperationRef.current = null;
            setSavingSharedDeck(false);
          }
        } else if (message.type === 'deck:conflict') {
          revisionRef.current = message.deck.revision;
          syncDeck(message.deck);
          setRemoteDeck(message.deck);
          pendingOperationRef.current = null;
          setSavingSharedDeck(false);
          setNotice('Another editor saved first. Your draft is still here; load their version or save your draft again.');
        } else if (message.type === 'deck:error') {
          pendingOperationRef.current = null;
          setSavingSharedDeck(false);
          setNotice(message.message);
          if (message.message.includes('access to this deck')) setCollaborationStatus('revoked');
        } else if (message.type === 'error') {
          reconnectEnabled = false;
          setCollaborationStatus('unavailable');
          socket.close();
        }
      });
      socket.addEventListener('close', () => {
        if (socketRef.current === socket) socketRef.current = null;
        if (!active) return;
        if (reconnectEnabled) {
          setCollaborationStatus('reconnecting');
          retryTimer = window.setTimeout(connect, Math.min(1000 * (2 ** retryAttempt), 15000));
          retryAttempt += 1;
        } else {
          setCollaborationStatus('unavailable');
        }
      });
    };

    connect();
    return () => {
      active = false;
      window.clearTimeout(retryTimer);
      if (socketRef.current?.readyState === WebSocket.OPEN) socketRef.current.close();
      socketRef.current = null;
    };
  }, [deckId, syncDeck]);

  useEffect(() => {
    const closeMenu = (event) => {
      if (!event.target.closest('.card-list li')) setSelectedCard(null);
    };
    document.addEventListener('pointerdown', closeMenu);
    return () => document.removeEventListener('pointerdown', closeMenu);
  }, []);

  const filtered = useMemo(() => cardsForDisplay
    .filter((card) => color === 'all' || card.color === color)
    .filter((card) => type === 'all' || getCardType(card) === type)
    .sort((first, second) => mana === 'high' ? (second.mana || 0) - (first.mana || 0) : mana === 'low' ? (first.mana || 0) - (second.mana || 0) : 0), [cardsForDisplay, cards, color, type, mana]);

  const updateCount = (name, change, metadata = {}) => setDeck((current) => {
    dirtyRef.current = true;
    const cards = current.cards.map((card) => card.name === name ? { ...card, ...metadata, count: card.count + change } : card).filter((card) => card.count > 0);
    if (change > 0 && !current.cards.some((card) => card.name === name)) cards.push({ name, ...metadata, count: 1 });
    if (change < 0 && !cards.some((card) => card.name === name)) setSelectedCard(null);
    return { ...current, cards };
  });

  const addScryfallCard = async (name) => {
    try {
      const response = await fetch(`/api/cards/named?exact=${encodeURIComponent(name)}`);
      if (!response.ok) throw new Error(`Scryfall card lookup returned ${response.status}`);
      const result = await response.json();
      const typeLine = result.type_line || '';
      const type = typeLine.includes('Land') ? 'land'
        : typeLine.includes('Creature') ? 'creature'
          : typeLine.includes('Instant') ? 'instant'
            : typeLine.includes('Sorcery') ? 'sorcery'
              : typeLine.includes('Artifact') ? 'artifact'
                : typeLine.includes('Enchantment') ? 'enchantment' : 'instant';
      const card = {
        name: result.name,
        mana: result.cmc || 0,
        color: result.colors?.[0]?.toLowerCase() || 'colorless',
        type,
      };
      setAvailableCards((current) => current.some((item) => item.name === card.name) ? current : [...current, card]);
      updateCount(card.name, 1, card);
      setSearch('');
      setNotice(`${card.name} added to the deck.`);
    } catch {
      setNotice(`Unable to load ${name} from Scryfall.`);
    }
  };

  const save = async (event) => {
    event.preventDefault();
    const token = getAuthToken();
    if (!token) {
      window.dispatchEvent(new Event('open-login-prompt'));
      return;
    }
    try {
      const savedDeck = {
        ...deck,
        cards: deck.cards.map((deckCard) => {
          const metadata = cardsForDisplay.find((card) => card.name === deckCard.name);
          return {
            ...deckCard,
            ...(metadata?.type || getCardType(metadata || {}) ? {
              type: metadata?.type || getCardType(metadata),
              mana: metadata?.mana ?? cards[deckCard.name]?.cmc ?? 0,
              color: metadata?.color || cards[deckCard.name]?.colors?.[0]?.toLowerCase() || 'colorless',
            } : {}),
          };
        }),
      };
      await validateDeck(savedDeck, token);
      if (deckId) {
        const socket = socketRef.current;
        if (!socket || socket.readyState !== WebSocket.OPEN || collaborationStatus !== 'connected') {
          throw new Error('The shared deck connection is unavailable. Reconnect before saving.');
        }
        const operationId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        pendingOperationRef.current = operationId;
        setSavingSharedDeck(true);
        socket.send(JSON.stringify({
          type: 'deck:save',
          deckId,
          baseRevision: revisionRef.current,
          operationId,
          deck: savedDeck,
        }));
        setNotice('Saving changes for collaborators...');
        return;
      }
      await saveDeck(savedDeck);
      navigate('/personal-decks');
    } catch (error) {
      setNotice(error.message);
    }
  };

  const selectCard = (cardKey, groupIndex, element) => {
    if (selectedCard === cardKey) {
      setSelectedCard(null);
      return;
    }
    const cardRect = element.getBoundingClientRect();
    const menuWidth = 164;
    const menuHeight = 180;
    const gap = 12;
    const previewOffset = 250;
    const previewOnLeft = groupIndex === 1 || groupIndex === 2 || groupIndex === 4 || groupIndex === 5;
    const navigationRight = document.querySelector('header')?.getBoundingClientRect().right || 0;
    const sameLeft = previewOnLeft ? cardRect.left - previewOffset - menuWidth : cardRect.right + previewOffset;
    const oppositeLeft = previewOnLeft ? cardRect.right + gap : cardRect.left - menuWidth - gap;
    const fitsHorizontally = (left) => left >= navigationRight && left + menuWidth <= window.innerWidth;
    const menuTop = cardRect.top + (cardRect.height - menuHeight) / 2;
    const fitsVertically = menuTop >= 0 && menuTop + menuHeight <= window.innerHeight;
    const sameFits = fitsHorizontally(sameLeft) && fitsVertically;
    const oppositeFits = fitsHorizontally(oppositeLeft) && fitsVertically;
    setMenuPlacement(sameFits ? 'same' : oppositeFits ? 'opposite' : 'contained');
    setSelectedCard(cardKey);
  };

  if (!params.has('fromDecks')) return null;
  const loadingSavedDeck = Boolean(deckId && decksLoading && !existingDeck);
  const failedToLoadDeck = Boolean(deckId && decksError && !existingDeck);
  const needsLoginForDeck = Boolean(deckId && !getAuthToken() && !existingDeck);
  const missingDeck = Boolean(deckId && getAuthToken() && !decksLoading && !decksError && !existingDeck);
  const stats = getDeckStats(deck);
  const cardTypeCounts = ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'land'].reduce((counts, cardType) => ({
    ...counts,
    [cardType]: deck.cards
      .filter((deckCard) => getCardType(cardsForDisplay.find((card) => card.name === deckCard.name) || {}) === cardType)
      .reduce((total, card) => total + card.count, 0),
  }), {});

  return <Layout builder footerText="PDF Decks helps you turn ideas into playable lists.">
    <main className="builder-main">
      {loadingSavedDeck ? <p role="status">Loading your saved deck...</p>
        : failedToLoadDeck ? <div role="alert"><p>{decksError}</p><button type="button" onClick={reloadDecks}>Retry</button></div>
          : needsLoginForDeck ? <div role="alert"><p>Please log in to load this saved deck.</p><button type="button" onClick={() => window.dispatchEvent(new Event('open-login-prompt'))}>Log in</button></div>
            : missingDeck ? <div role="alert"><p>That saved deck could not be found.</p><button type="button" onClick={() => navigate('/personal-decks')}>Back to my decks</button></div>
              : <>
      {deckId && <p className="status" role="status">{collaborationStatus === 'connected' ? 'Live editing connected' : collaborationStatus === 'revoked' ? 'Editing access revoked' : `Live editing ${collaborationStatus}...`}</p>}
      {remoteDeck && <div className="status" role="alert"><p>A newer saved version is available (revision {remoteDeck.revision}). Your local draft has not been overwritten.</p><button type="button" onClick={() => { setDeck(remoteDeck); revisionRef.current = remoteDeck.revision; dirtyRef.current = false; setRemoteDeck(null); setNotice('Loaded the latest shared version.'); }}>Load latest version</button><button type="button" onClick={() => setRemoteDeck(null)}>Keep my draft</button></div>}
      <form className="builder-toolbar" role="search" onSubmit={(event) => event.preventDefault()}>
        <label htmlFor="card-search">Search cards</label>
        <div className="card-search-field">
          <input id="card-search" type="search" placeholder="Search by card name" value={search} onChange={(event) => setSearch(event.target.value)} />
          {(suggestions.length > 0 || suggestionsLoading) && <ul className="card-suggestions" aria-label="Card suggestions">
            {suggestionsLoading && <li className="suggestions-status">Searching Scryfall...</li>}
            {suggestions.map((suggestion) => <li key={suggestion}><button type="button" onClick={() => addScryfallCard(suggestion)}>{suggestion}</button></li>)}
          </ul>}
        </div>
        <label htmlFor="sort-mana">Mana value</label>
        <select id="sort-mana" value={mana} onChange={(event) => setMana(event.target.value)}><option value="none">Any</option><option value="low">Low to high</option><option value="high">High to low</option></select>
        <label htmlFor="sort-color">Color</label>
        <select id="sort-color" value={color} onChange={(event) => setColor(event.target.value)}><option value="all">All colors</option>{['blue', 'red', 'green', 'white', 'colorless'].map((value) => <option key={value} value={value}>{value}</option>)}</select>
        <label htmlFor="sort-type">Card type</label>
        <select id="sort-type" value={type} onChange={(event) => setType(event.target.value)}><option value="all">All types</option>{['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'land'].map((value) => <option key={value} value={value}>{value}</option>)}</select>
      </form>
      <section className="builder-workspace" aria-labelledby="deck-editor-title">
        <form className="deck-editor-heading" onSubmit={save}>
          <div><label htmlFor="deck-name">Deck name</label><input id="deck-name" value={deck.name} onChange={(event) => { dirtyRef.current = true; setDeck((current) => ({ ...current, name: event.target.value })); }} /></div>
          <p className="deck-total">{stats.total} cards</p>
          <button type="submit" disabled={savingSharedDeck}>{savingSharedDeck ? 'Saving...' : 'Save Deck'}</button>
          <button type="button" disabled={savingSharedDeck} onClick={() => { dirtyRef.current = true; setDeck((current) => ({ ...current, cards: [] })); }}>Clear cards</button>
        </form>
        {notice && <p className="status" role="alert">{notice}</p>}
        <h3 id="deck-editor-title">Choose cards for {deck.name}</h3>
        <div className="card-groups">
          {['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'land'].map((group, groupIndex) => {
            const groupCards = filtered.filter((card) => getCardType(card) === group);
            if (!groupCards.length) return null;
            return <section className={`card-group card-group-${groupIndex + 1}`} key={group}><h4>{group[0].toUpperCase() + group.slice(1)} ({cardTypeCounts[group]})</h4><ul className="card-list">
              {groupCards.flatMap((card) => {
                const cardData = cards[card.name];
                const imageUrl = cardData?.image_uris?.normal || cardData?.card_faces?.[0]?.image_uris?.normal;
                const count = countCards(deck.cards, card.name);
                return Array.from({ length: count }, (_, copyIndex) => {
                  const cardKey = `${card.name}-${copyIndex}`;
                  const isSelected = selectedCard === cardKey;
                  return <li key={cardKey} className={`${count ? 'in-deck' : ''}${isSelected ? ' selected' : ''}`} onClick={(event) => selectCard(cardKey, groupIndex, event.currentTarget)} aria-label={`${card.name}, ${count} in deck`} aria-pressed={isSelected} tabIndex="0" onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectCard(cardKey, groupIndex, event.currentTarget); } }}>
                  {imageUrl && <><img className="card-image" src={imageUrl} alt={`${card.name} card image`} loading="lazy" /><img className="card-preview" src={imageUrl} alt="" aria-hidden="true" loading="lazy" /></>}
                  <div className={`card-controls ${menuPlacement}-menu`} aria-label={`${card.name} actions`} onClick={(event) => event.stopPropagation()}><strong>{card.name}</strong><span>{count} in deck</span><button className="remove-one-button" type="button" onClick={() => updateCount(card.name, -1)} disabled={!count}>Remove one</button><button className="add-one-button" type="button" onClick={() => updateCount(card.name, 1)}>Add one</button><button className="remove-all-button" type="button" onClick={() => { updateCount(card.name, -count); setSelectedCard(null); }} disabled={!count}>Remove all</button></div>
                  </li>;
                });
              })}
            </ul></section>;
          })}
        </div>
        <p className="status" aria-live="polite">Creatures: {cardTypeCounts.creature} · Instants: {cardTypeCounts.instant} · Sorceries: {cardTypeCounts.sorcery} · Artifacts: {cardTypeCounts.artifact} · Enchantments: {cardTypeCounts.enchantment} · Lands: {cardTypeCounts.land} · Total: {stats.total}</p>
      </section>
            </>}
    </main>
  </Layout>;
}
