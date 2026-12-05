import './index.css';
import { Link } from 'react-router-dom';
import { handlePersonalDecksClick, Layout } from '../src/components/SiteLayout.jsx';

export default function HomePage() {
  return <Layout footerText="PDF Decks is the place where ideas become real.">
    <main>
      <section aria-labelledby="author-title"><h2 id="author-title">Noah Sparks</h2><p><a href="https://github.com/Mathsquirrel/startup">View the GitHub repository</a></p></section>
      <section className="hero" aria-labelledby="hero-title"><div className="hero-copy"><p className="kicker">A workshop for your next game</p><h2 id="hero-title">Build a deck worth shuffling.</h2><p>PDF Decks is an MTG deckbuilder for brewing lists, finding the right cards, and keeping every idea in one place.</p><div className="hero-actions"><Link className="button" to="/personal-decks" onClick={handlePersonalDecksClick}>Open My Decks</Link><Link className="text-link" to="/public-decks">Browse public decks</Link></div></div></section>
      <section aria-labelledby="tools-title"><div className="section-heading"><h3 id="tools-title">From first idea to finished list.</h3><p>Everything you need to keep brewing.</p></div><div className="tools"><article className="tool"><span className="tool-number">01 / BUILD</span><h4>Shape the main deck</h4><p>Assemble a list and see the cards as you add them.</p><Link className="text-link" to="/builder?fromDecks=1">Start a deck</Link></article><article className="tool"><span className="tool-number">02 / DISCOVER</span><h4>Find your next card</h4><p>Search the card pool and explore ideas from other brewers.</p><Link className="text-link" to="/public-decks">See the shelf</Link></article><article className="tool"><span className="tool-number">03 / KEEP</span><h4>Save every version</h4><p>Return to your personal decks whenever inspiration strikes.</p><Link className="text-link" to="/personal-decks" onClick={handlePersonalDecksClick}>Open my decks</Link></article></div></section>
      <section className="upcoming-section" aria-labelledby="upcoming-title">
        <div className="section-heading">
          <h3 id="upcoming-title">Upcoming features</h3>
          <p>On the roadmap</p>
        </div>
        <article className="upcoming-feature">
          <span className="tool-number">COMING SOON</span>
          <h4>Playtest your decks</h4>
          <p>A playtesting mode is planned to help you run through your decks and tune them before game night.</p>
        </article>
      </section>
    </main>
  </Layout>;
}