import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import poisonDartLogo from '../../images/poisonDart.png';
import { authRequest, getAuthToken, getCurrentUser, getFriends, removeFriend, setAuthToken } from '../api.js';

const imageUrl = (name) => `/images/${name}`;
export function handlePersonalDecksClick(event) {
  if (!getAuthToken()) {
    event.preventDefault();
    window.dispatchEvent(new Event('open-login-prompt'));
  }
}

export function Header({ builder = false }) {
  const [collapsed, setCollapsed] = useState(false);
  const [username, setUsername] = useState('');
  const [loggedIn, setLoggedIn] = useState(() => Boolean(getAuthToken()));
  const [authChecking, setAuthChecking] = useState(() => Boolean(getAuthToken()));
  const [authRetry, setAuthRetry] = useState(0);
  const [onlineFriends, setOnlineFriends] = useState(() => new Set());
  const [presenceStatus, setPresenceStatus] = useState('offline');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [registerPromptOpen, setRegisterPromptOpen] = useState(false);
  const [loginPromptOpen, setLoginPromptOpen] = useState(false);
  const [friends, setFriends] = useState([]);
  const [incomingFriendRequests, setIncomingFriendRequests] = useState([]);
  const [outgoingFriendRequests, setOutgoingFriendRequests] = useState([]);
  const [friendName, setFriendName] = useState('');
  const [friendError, setFriendError] = useState('');
  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const [friendRequestOpen, setFriendRequestOpen] = useState(false);
  const [selectedFriend, setSelectedFriend] = useState(null);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    document.body.classList.toggle('builder-nav-collapsed', builder && collapsed);
    return () => document.body.classList.remove('builder-nav-collapsed');
  }, [builder, collapsed]);

  useEffect(() => {
    if (!loginPromptOpen) return undefined;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [loginPromptOpen]);

  useEffect(() => {
    const openPrompt = () => setLoginPromptOpen(true);
    window.addEventListener('open-login-prompt', openPrompt);
    return () => window.removeEventListener('open-login-prompt', openPrompt);
  }, []);

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setAuthChecking(false);
      return undefined;
    }

    let active = true;
    setAuthChecking(true);
    setAuthError('');
    getCurrentUser(token).then((user) => {
      if (!active || getAuthToken() !== token) return;
      setUsername(user.username);
      setLoggedIn(true);
      setAuthChecking(false);
      getFriends(token).then((friendState) => {
        if (!active || getAuthToken() !== token) return;
        setFriends(friendState.friends);
        setIncomingFriendRequests(friendState.incomingRequests);
        setOutgoingFriendRequests(friendState.outgoingRequests);
        setFriendError('');
        setAuthError('');
      }).catch((error) => {
        if (!active || getAuthToken() !== token) return;
        if (error.status === 401) {
          setAuthToken(null);
          setLoggedIn(false);
          setFriends([]);
          setAuthError(error.message);
          window.dispatchEvent(new Event('auth-changed'));
        } else {
          setAuthError(error.message);
        }
      });
    }).catch((error) => {
      if (!active || getAuthToken() !== token) return;
      setAuthError(error.message);
      if (error.status === 401) {
        setAuthToken(null);
        setLoggedIn(false);
        setFriends([]);
        window.dispatchEvent(new Event('auth-changed'));
      }
      setAuthChecking(false);
    });
    return () => { active = false; };
  }, [authRetry]);

  const completeLogin = (result) => {
    setAuthToken(result.token);
    setUsername(result.username);
    setAuthChecking(false);
    setAuthError('');
    setPassword('');
    setLoggedIn(true);
    getFriends(result.token).then((friendState) => {
      if (getAuthToken() !== result.token) return;
      setFriends(friendState.friends);
      setIncomingFriendRequests(friendState.incomingRequests);
      setOutgoingFriendRequests(friendState.outgoingRequests);
    }).catch((error) => {
      if (getAuthToken() !== result.token) return;
      setFriends([]);
      setIncomingFriendRequests([]);
      setOutgoingFriendRequests([]);
      setAuthError(error.message);
    });
    window.dispatchEvent(new Event('auth-changed'));
  };

  const submitAuth = async (event) => {
    event.preventDefault();
    setAuthError('');
    try {
      const result = await authRequest('/auth/login', { username, password });
      completeLogin(result);
    } catch (error) {
      setAuthError(error.message);
    }
  };

  const submitRegistration = async (event) => {
    event.preventDefault();
    setAuthError('');
    try {
      await authRequest('/auth/register', { username, password });
      const result = await authRequest('/auth/login', { username, password });
      completeLogin(result);
      setRegisterPromptOpen(false);
    } catch (error) {
      setAuthError(error.message);
    }
  };

  const logout = async () => {
    const token = getAuthToken();
    try {
      if (token) await authRequest('/auth/logout', {}, token);
    } catch {
      // The local session is cleared even if the server session already expired.
    }
    setAuthToken(null);
    setLoggedIn(false);
    setAuthChecking(false);
    setUsername('');
    setPassword('');
    setAuthError('');
    setFriends([]);
    setIncomingFriendRequests([]);
    setOutgoingFriendRequests([]);
    window.dispatchEvent(new Event('auth-changed'));
    if (location.pathname === '/personal-decks' || location.pathname === '/builder') {
      navigate('/', { replace: true });
    }
  };

  const submitFriend = async (event) => {
    event.preventDefault();
    setFriendError('');
    try {
      await authRequest('/friends', { username: friendName }, getAuthToken());
      const friendState = await getFriends(getAuthToken());
      setFriends(friendState.friends);
      setIncomingFriendRequests(friendState.incomingRequests);
      setOutgoingFriendRequests(friendState.outgoingRequests);
      setFriendName('');
      setAddFriendOpen(false);
    } catch (error) {
      setFriendError(error.message);
    }
  };

  const respondToFriendRequest = async (requesterName, action) => {
    setFriendError('');
    try {
      await authRequest('/friends/respond', { username: requesterName, action }, getAuthToken());
      const friendState = await getFriends(getAuthToken());
      setFriends(friendState.friends);
      setIncomingFriendRequests(friendState.incomingRequests);
      setOutgoingFriendRequests(friendState.outgoingRequests);
      if (!friendState.incomingRequests.length) setFriendRequestOpen(false);
    } catch (error) {
      setFriendError(error.message);
    }
  };

  const removeSelectedFriend = async () => {
    if (!selectedFriend) return;
    setFriendError('');
    try {
      await removeFriend(selectedFriend.name, getAuthToken());
      const friendState = await getFriends(getAuthToken());
      setFriends(friendState.friends);
      setIncomingFriendRequests(friendState.incomingRequests);
      setOutgoingFriendRequests(friendState.outgoingRequests);
      setSelectedFriend(null);
    } catch (error) {
      setFriendError(error.message);
    }
  };

  useEffect(() => {
    const updateAuth = () => {
      const token = getAuthToken();
      setLoggedIn(Boolean(token));
    };
    window.addEventListener('auth-changed', updateAuth);
    return () => window.removeEventListener('auth-changed', updateAuth);
  }, []);

  useEffect(() => {
    const token = getAuthToken();
    if (!loggedIn || !token) {
      setOnlineFriends(new Set());
      setPresenceStatus('offline');
      return undefined;
    }

    let active = true;
    let reconnectEnabled = true;
    let retryAttempt = 0;
    let retryTimer;
    let socket;

    const connect = () => {
      if (!active) return;
      setPresenceStatus(retryAttempt ? 'reconnecting' : 'connecting');
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const connection = new WebSocket(`${protocol}//${window.location.host}/ws`);
      socket = connection;
      connection.addEventListener('open', () => {
        if (!active) {
          connection.close();
          return;
        }
        connection.send(JSON.stringify({ type: 'authenticate', token }));
      });
      connection.addEventListener('message', (event) => {
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          setPresenceStatus('unavailable');
          return;
        }
        if (!message || typeof message !== 'object') {
          setPresenceStatus('unavailable');
          return;
        }
        if (message.type === 'authenticated') {
          retryAttempt = 0;
          setPresenceStatus('connected');
        } else if (message.type === 'presence' && Array.isArray(message.onlineFriends)) {
          setOnlineFriends(new Set(message.onlineFriends.map((name) => name.toLowerCase())));
        } else if (message.type === 'decks:refresh') {
          window.dispatchEvent(new Event('auth-changed'));
        } else if (message.type === 'error') {
          reconnectEnabled = false;
          setPresenceStatus('unavailable');
          connection.close();
        }
      });
      connection.addEventListener('close', () => {
        if (!active) return;
        setOnlineFriends(new Set());
        if (reconnectEnabled) {
          setPresenceStatus('reconnecting');
          retryTimer = window.setTimeout(connect, Math.min(1000 * (2 ** retryAttempt), 15000));
          retryAttempt += 1;
        } else {
          setPresenceStatus('unavailable');
        }
      });
    };

    connect();
    return () => {
      active = false;
      window.clearTimeout(retryTimer);
      if (socket?.readyState === WebSocket.OPEN) socket.close();
    };
  }, [loggedIn]);

  const visibleFriends = friends.map((friend) => ({
    ...friend,
    status: onlineFriends.has(friend.name.toLowerCase()) ? 'online' : 'offline',
  }));

  return <header className={builder ? `collapsible-sidebar${collapsed ? ' nav-collapsed' : ''}` : ''}>
    <div className="header-inner">
      <div className="brand">
        <img className="brand-logo" src={poisonDartLogo} alt="Poison dart frog logo" />
        <h1>PDF DECKS</h1>
        {loggedIn ? <div className="login-form">{authChecking ? <strong>Restoring session...</strong> : username ? <strong>Welcome {username}</strong> : <strong>Session check failed</strong>}{!authChecking && !username && <button type="button" onClick={() => setAuthRetry((attempt) => attempt + 1)}>Retry</button>}<button type="button" onClick={logout}>Log Out</button>{authError && <p role="alert">{authError}</p>}</div> : <form className="login-form" onSubmit={submitAuth}>
          <label htmlFor={`${builder ? 'builder' : location.pathname.slice(1) || 'index'}-username`}>Username</label>
          <input id={`${builder ? 'builder' : location.pathname.slice(1) || 'index'}-username`} name="username" type="text" placeholder="Username" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} />
          <label htmlFor={`${builder ? 'builder' : location.pathname.slice(1) || 'index'}-password`}>Password</label>
          <input id={`${builder ? 'builder' : location.pathname.slice(1) || 'index'}-password`} name="password" type="password" placeholder="Password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
          <button type="submit">Log In</button>
          <button type="button" onClick={() => { setRegisterPromptOpen(true); setAuthError(''); }}>Need an account?</button>
          {authError && <p role="alert">{authError}</p>}
        </form>}
      </div>
      <section className="friend-list" aria-labelledby="friends-title"><h2 id="friends-title">Friends{loggedIn && <span className={`presence-connection ${presenceStatus}`} aria-live="polite">{presenceStatus === 'connected' ? 'Live' : presenceStatus === 'offline' ? 'Offline' : presenceStatus === 'unavailable' ? 'Unavailable' : 'Connecting...'}</span>}</h2>{loggedIn ? <><ul>{visibleFriends.map((friend) => <li key={friend.name}><span>{friend.name}<small className="friend-presence-label">{friend.status}</small></span><button className="friend-remove-dot" type="button" aria-label={`Remove ${friend.name} (${friend.status})`} title={`Remove ${friend.name}`} onClick={() => { setFriendError(''); setSelectedFriend(friend); }}><span className={`status-dot ${friend.status}`} aria-label={friend.status} /><span className="friend-remove-x" aria-hidden="true">×</span></button></li>)}</ul><button className="add-friend-button" type="button" onClick={() => { setFriendError(''); incomingFriendRequests.length ? setFriendRequestOpen(true) : setAddFriendOpen(true); }}>{incomingFriendRequests.length ? 'Incoming Request' : 'Add a Friend'}</button></> : <><ul /><p className="friend-login-note">No Friends Have Been Added Yet</p></>}</section>
      <nav className="btn-group" aria-label="Primary navigation">
        <NavLink className="btn btn-primary" to="/">Home</NavLink>
        <NavLink className="btn btn-primary" to="/public-decks">Public Decks</NavLink>
        {loggedIn ? <NavLink className="btn btn-primary" to="/personal-decks">My Decks</NavLink> : <button className="btn btn-primary" type="button" onClick={() => setLoginPromptOpen(true)}>My Decks</button>}
      </nav>
      {builder && <button className="nav-toggle" type="button" aria-expanded={!collapsed} aria-label={collapsed ? 'Open navigation' : 'Close navigation'} onClick={() => setCollapsed((value) => !value)} />}
    </div>
    {loginPromptOpen && <div className="login-prompt-overlay" role="dialog" aria-modal="true" aria-labelledby="login-prompt-title"><div className="login-prompt"><p id="login-prompt-title">Please log in or create an account to save personal decks!</p><button type="button" onClick={() => setLoginPromptOpen(false)}>Ok</button></div></div>}
    {registerPromptOpen && <div className="login-prompt-overlay" role="dialog" aria-modal="true" aria-labelledby="register-title"><form className="login-prompt registration-prompt" onSubmit={submitRegistration}><button className="modal-close registration-close" type="button" aria-label="Close registration" onClick={() => setRegisterPromptOpen(false)}>×</button><h2 id="register-title">Create an account</h2><div className="registration-field"><label htmlFor="register-username">Username</label><input id="register-username" type="text" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required /></div><div className="registration-field"><label htmlFor="register-password">Password</label><input id="register-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></div><button type="submit">Register</button>{authError && <p role="alert">{authError}</p>}</form></div>}
    {friendRequestOpen && <div className="login-prompt-overlay" role="dialog" aria-modal="true" aria-labelledby="friend-request-title"><div className="login-prompt registration-prompt"><button className="modal-close registration-close" type="button" aria-label="Close friend requests" onClick={() => setFriendRequestOpen(false)}>×</button><h2 id="friend-request-title">Incoming Requests</h2>{incomingFriendRequests.map((requesterName) => <div className="friend-request" key={requesterName}><strong>{requesterName}</strong><div className="friend-prompt-actions"><button type="button" onClick={() => respondToFriendRequest(requesterName, 'accept')}>Accept</button><button type="button" onClick={() => respondToFriendRequest(requesterName, 'deny')}>Deny</button></div></div>)}{friendError && <p role="alert">{friendError}</p>}</div></div>}
    {selectedFriend && <div className="login-prompt-overlay" role="dialog" aria-modal="true" aria-labelledby="selected-friend-title"><div className="login-prompt registration-prompt"><button className="modal-close registration-close" type="button" aria-label="Close friend details" onClick={() => setSelectedFriend(null)}>×</button><h2 id="selected-friend-title">{selectedFriend.name}</h2><div className="friend-prompt-actions"><button type="button" onClick={removeSelectedFriend}>Remove Friend</button><button type="button" onClick={() => setSelectedFriend(null)}>Close</button></div>{friendError && <p role="alert">{friendError}</p>}</div></div>}
    {addFriendOpen && <div className="login-prompt-overlay" role="dialog" aria-modal="true" aria-labelledby="add-friend-title"><form className="login-prompt registration-prompt" onSubmit={submitFriend}><button className="modal-close registration-close" type="button" aria-label="Close add friend dialog" onClick={() => setAddFriendOpen(false)}>×</button><h2 id="add-friend-title">Add a Friend</h2><div className="registration-field"><label htmlFor="friend-name">Username</label><input id="friend-name" type="text" value={friendName} onChange={(event) => setFriendName(event.target.value)} required /></div><div className="friend-prompt-actions"><button type="submit">Add Friend</button></div>{friendError && <p role="alert">{friendError}</p>}</form></div>}
  </header>;
}

export function Layout({ children, builder = false, footerText }) {
  return <><Header builder={builder} />{children}<footer><p>{footerText}</p></footer></>;
}

export { imageUrl };