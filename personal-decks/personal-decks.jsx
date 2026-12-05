import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import './personal-decks.css';
import { Layout } from '../src/components/SiteLayout.jsx';
import useScryfallImages from '../src/hooks/useScryfallImages.js';
import useScryfallCards from '../src/hooks/useScryfallCards.js';
import cardsOnTableImage from '../images/cardsOnTable.png';
import { getDeckStats, useDecks } from '../src/context/DeckContext.jsx';
import {
  addDeckCollaborator,
  getAuthToken,
  getDeckCollaborators,
  getFriends,
  publishDeckToService,
  removeDeckCollaborator,
} from '../src/api.js';
import { handlePersonalDecksClick } from '../src/components/SiteLayout.jsx';

function DeckDialog({ deck, image, cardDetails, onClose, onEdit, onShare, onDelete, onManageEditors }) {
  const stats = getDeckStats(deck, cardDetails);
  return <dialog open className="deck-dialog"><button className="modal-close" type="button" aria-label="Close deck details" onClick={onClose}>×</button>{image && <img className="deck-preview-image" src={image} alt={`${deck.name} featured card`} />}<p className="eyebrow">Deck details</p><h2>{deck.name}</h2>{deck.permission === 'edit' && <p>Shared by {deck.owner}</p>}<dl className="deck-stats"><div><dt>Total</dt><dd>{stats.total}</dd></div><div><dt>Creatures</dt><dd>{stats.creatures}</dd></div><div><dt>Lands</dt><dd>{stats.lands}</dd></div><div><dt>Sorceries</dt><dd>{stats.sorceries}</dd></div><div><dt>Enchantments</dt><dd>{stats.enchantments}</dd></div><div><dt>Instants</dt><dd>{stats.instants}</dd></div></dl><ul className="saved-card-list">{deck.cards.map((card) => <li key={card.name}>{card.name}<span>{card.count}</span></li>)}</ul><div className="modal-actions"><Link className="modal-action" to={`/builder?fromDecks=1&deckId=${deck.id}`} onClick={onEdit}>Edit deck</Link>{deck.permission !== 'edit' && <button className="modal-action" type="button" onClick={onManageEditors}>Manage editors</button>}<button className="modal-action" type="button" onClick={onShare}>Share</button>{deck.permission !== 'edit' && <button className="modal-action delete-action" type="button" onClick={onDelete}>Delete</button>}</div></dialog>;
}

function CollaboratorsDialog({ deck, onClose, onUpdated }) {
  const { syncDeck } = useDecks();
  const [friends, setFriends] = useState([]);
  const [collaborators, setCollaborators] = useState(deck.collaborators || []);
  const [friendName, setFriendName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const token = getAuthToken();
    Promise.all([getFriends(token), getDeckCollaborators(deck.id, token)]).then(([friendState, deckCollaborators]) => {
      if (!active) return;
      setFriends(friendState.friends);
      setCollaborators(deckCollaborators);
    }).catch((loadError) => {
      if (active) setError(loadError.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [deck.id]);

  const updateCollaborators = (nextCollaborators) => {
    const updatedDeck = { ...deck, collaborators: nextCollaborators };
    setCollaborators(nextCollaborators);
    syncDeck(updatedDeck);
    onUpdated(updatedDeck);
  };

  const addCollaborator = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const result = await addDeckCollaborator(deck.id, friendName, getAuthToken());
      updateCollaborators(result.collaborators);
      setFriendName('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const removeCollaborator = async (username) => {
    setSaving(true);
    setError('');
    try {
      const nextCollaborators = await removeDeckCollaborator(deck.id, username, getAuthToken());
      updateCollaborators(nextCollaborators);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const availableFriends = friends.filter((friend) => !collaborators.some((collaborator) => collaborator.username.toLowerCase() === friend.name.toLowerCase()));
  return (
    <div className="login-prompt-overlay collaborators-overlay" role="dialog" aria-modal="true" aria-labelledby="collaborators-title">
      <section className="login-prompt registration-prompt collaborators-dialog">
        <button className="modal-close registration-close" type="button" aria-label="Close editor settings" onClick={onClose}>×</button>
        <h2 id="collaborators-title">Manage editors</h2>
        <p className="collaborators-intro">Editors can make and save changes to this deck.</p>
        {loading ? <p role="status">Loading friends...</p> : <>
          <section className="collaborator-section" aria-labelledby="current-editors-title">
            <h3 id="current-editors-title">Editors with access</h3>
            {collaborators.length
              ? <ul className="collaborator-list">{collaborators.map((collaborator) => (
                <li key={collaborator.username}>
                  <span>{collaborator.username}</span>
                  <button className="collaborator-remove" type="button" disabled={saving} onClick={() => removeCollaborator(collaborator.username)}>Remove</button>
                </li>
              ))}</ul>
              : <p className="collaborator-empty">No editors have access yet.</p>}
          </section>
          {availableFriends.length
            ? <section className="collaborator-section" aria-labelledby="add-editor-title">
              <h3 id="add-editor-title">Add a friend</h3>
              <p className="collaborator-help">Choose a friend to give edit access.</p>
              <form className="collaborator-form" onSubmit={addCollaborator}>
                <label htmlFor="deck-collaborator">Friend</label>
                <div className="collaborator-form-row">
                  <select id="deck-collaborator" value={friendName} onChange={(event) => setFriendName(event.target.value)} required>
                    <option value="">Choose a friend</option>
                    {availableFriends.map((friend) => <option key={friend.name} value={friend.name}>{friend.name}</option>)}
                  </select>
                  <button type="submit" disabled={saving || !friendName}>{saving ? 'Saving...' : 'Add editor'}</button>
                </div>
              </form>
            </section>
            : <p className="collaborator-empty">All your friends already have access, or you have no friends to add.</p>}
        </>}
        {error && <p className="collaborator-error" role="alert">{error}</p>}
      </section>
    </div>
  );
}

export default function PersonalDecksPage() {
  const { decks, deleteDeck, loading, error, reloadDecks, syncDeck } = useDecks();
  const [selected, setSelected] = useState(null);
  const [shareCandidate, setShareCandidate] = useState(null);
  const [collaboratorDeck, setCollaboratorDeck] = useState(null);
  const images = useScryfallImages(decks.flatMap((deck) => deck.cards[0] ? [{ cardName: deck.cards[0].name }] : []));
  const cardDetails = useScryfallCards(decks.flatMap((deck) => deck.cards.map((card) => card.name)));
  useEffect(() => {
    if (!shareCandidate) return undefined;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [shareCandidate]);
  const share = () => {
    if (!getAuthToken()) {
      window.dispatchEvent(new Event('open-login-prompt'));
      return;
    }
    setShareCandidate(selected);
  };
  const edit = (event) => {
    if (!getAuthToken()) {
      event.preventDefault();
      window.dispatchEvent(new Event('open-login-prompt'));
    }
  };
  const deleteSelected = async () => {
    if (!getAuthToken()) {
      window.dispatchEvent(new Event('open-login-prompt'));
      return;
    }
    try {
      await deleteDeck(selected.id);
      setSelected(null);
    } catch (error) {
      window.alert(error.message);
    }
  };
  const publishDeck = async () => {
    const token = getAuthToken();
    if (!token) {
      window.dispatchEvent(new Event('open-login-prompt'));
      return;
    }
    const publishedDeck = {
      id: shareCandidate.id,
      name: shareCandidate.name,
      cards: shareCandidate.cards,
    };
    try {
      await publishDeckToService(publishedDeck, token);
      setShareCandidate(null);
      setSelected(null);
    } catch {
      setShareCandidate(null);
    }
  };
  return <Layout footerText="Your decks, your experiments, your next great game."><main><div className="intro"><div><p className="eyebrow">Your private vault</p><h2>Keep every brew close at hand.</h2><p>Review your saved lists, return to unfinished ideas, and share a deck when it is ready for the table.</p></div></div><section aria-labelledby="saved-title"><h3 id="saved-title">Saved decklists</h3>{loading && <p role="status">Loading saved decks...</p>}{error && <div role="alert"><p>{error}</p><button type="button" onClick={reloadDecks}>Retry</button></div>}{!loading && !error && !decks.length && <p>No saved decks yet. Create one to get started.</p>}<div className="deck-grid saved-deck-grid">{decks.map((deck) => { const stats = getDeckStats(deck, cardDetails); return <button className="deck" key={deck.id} style={images[deck.cards[0]?.name] ? { backgroundImage: `url('${images[deck.cards[0].name]}')` } : undefined} onClick={() => setSelected(deck)}><h4>{deck.name}</h4><p className="meta">{deck.permission === 'edit' ? `Shared by ${deck.owner} · ` : ''}{stats.total} cards · {stats.creatures} creatures · {stats.lands} lands</p></button>; })}<Link className="deck create-deck" style={{ backgroundImage: `url('${cardsOnTableImage}')` }} to="/builder?fromDecks=1" onClick={handlePersonalDecksClick}><span aria-hidden="true">+</span><h4>Create deck</h4><p className="meta">Start with a blank list</p></Link></div></section>  </main>{selected && <DeckDialog deck={selected} image={images[selected.cards[0]?.name]} cardDetails={cardDetails} onClose={() => setSelected(null)} onEdit={edit} onShare={share} onDelete={deleteSelected} onManageEditors={() => setCollaboratorDeck(selected)} />}{collaboratorDeck && <CollaboratorsDialog deck={collaboratorDeck} onClose={() => setCollaboratorDeck(null)} onUpdated={(updatedDeck) => { syncDeck(updatedDeck); setSelected(updatedDeck); setCollaboratorDeck(updatedDeck); }} />}{shareCandidate && <div className="share-confirmation-overlay" role="dialog" aria-modal="true" aria-labelledby="share-confirmation-title"><div className="share-confirmation"><p id="share-confirmation-title">Are you sure you want to publish this deck?</p><div className="modal-actions"><button className="modal-action" type="button" onClick={publishDeck}>Yes</button><button className="modal-action" type="button" onClick={() => setShareCandidate(null)}>No</button></div></div></div>}</Layout>;
}
