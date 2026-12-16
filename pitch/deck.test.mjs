import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.join(__dirname, 'index.html');
const cssPath = path.join(__dirname, 'styles.css');
const jsPath = path.join(__dirname, 'deck.js');
const scriptPath = path.join(__dirname, 'SCRIPT.md');

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSlides(html) {
  const regex = /<section\b([^>]*)>([\s\S]*?)<\/section>/gi;
  const slides = [];
  let match;
  while ((match = regex.exec(html)) !== null) {
    const attrs = match[1];
    const body = match[2];
    const isAppendix = /data-slide-type="appendix"/i.test(attrs);
    const noteMatch = body.match(/<div[^>]*data-role="slide-notes"[^>]*>([\s\S]*?)<\/div>/i);
    const notes = noteMatch ? stripTags(noteMatch[1]) : '';
    const visibleHtml = noteMatch ? body.replace(noteMatch[0], '') : body;
    const visibleText = stripTags(visibleHtml);
    slides.push({ attrs, body, isAppendix, notes, visibleText });
  }
  return slides;
}

describe('Seam 1: Deck shell, controls, navigation, and Slide 1 reveal', () => {
  it('ships runnable index.html, styles.css, and deck.js', () => {
    assert.ok(fs.existsSync(indexPath), 'pitch/index.html must exist');
    assert.ok(fs.existsSync(cssPath), 'pitch/styles.css must exist');
    assert.ok(fs.existsSync(jsPath), 'pitch/deck.js must exist');
  });

  it('exposes slide counter, prev/next, restart, fullscreen, and notes controls', () => {
    const html = fs.readFileSync(indexPath, 'utf8');
    assert.match(html, /data-control="prev"/);
    assert.match(html, /data-control="next"/);
    assert.match(html, /data-control="restart"/);
    assert.match(html, /data-control="fullscreen"/);
    assert.match(html, /data-control="notes"/);
    assert.match(html, /data-role="counter"/);
    assert.match(html, /data-role="notes-panel"/);
  });

  it('supports keyboard navigation, bounds clamping, restart, and Slide 1 reveal steps', async () => {
    const { createDeckController } = await import('./deck.js');
    const deck = createDeckController({
      timedCount: 8,
      totalCount: 9,
      stepCounts: { 0: 3 },
    });

    assert.equal(deck.getState().slideIndex, 0);
    assert.equal(deck.getState().stepIndex, 0);
    assert.equal(deck.formatCounter(), '1 / 8');

    deck.next();
    assert.equal(deck.getState().slideIndex, 0);
    assert.equal(deck.getState().stepIndex, 1);

    deck.next();
    deck.next();
    assert.equal(deck.getState().slideIndex, 0);
    assert.equal(deck.getState().stepIndex, 3);

    deck.next();
    assert.equal(deck.getState().slideIndex, 1);
    assert.equal(deck.getState().stepIndex, 0);
    assert.equal(deck.formatCounter(), '2 / 8');

    deck.goEnd();
    assert.equal(deck.getState().slideIndex, 8);
    assert.equal(deck.formatCounter(), 'Appendix');

    deck.next();
    assert.equal(deck.getState().slideIndex, 8);

    deck.prev();
    assert.equal(deck.getState().slideIndex, 7);
    assert.equal(deck.formatCounter(), '8 / 8');

    deck.restart();
    assert.equal(deck.getState().slideIndex, 0);
    assert.equal(deck.getState().stepIndex, 0);
    assert.equal(deck.formatCounter(), '1 / 8');

    assert.equal(deck.getState().notesOpen, false);
    deck.toggleNotes();
    assert.equal(deck.getState().notesOpen, true);
  });
});

describe('Seam 2: Eight timed slides, 3 hooks, SVG diagram, demo, market, timeline, founder bio, and appendix', () => {
  it('contains exactly 8 timed slides and 1 appendix slide', () => {
    const html = fs.readFileSync(indexPath, 'utf8');
    const slides = extractSlides(html);
    const timed = slides.filter((s) => !s.isAppendix);
    const appendix = slides.filter((s) => s.isAppendix);
    assert.equal(timed.length, 8, 'Must have 8 timed slides');
    assert.equal(appendix.length, 1, 'Must have 1 appendix slide');
  });

  it('Slide 1 presents the illustrative €490 scenario with 10 orders and transition', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s1 = slides[0];
    assert.match(s1.visibleText, /Illustrative scenario/i);
    assert.match(s1.visibleText, /€49/);
    assert.match(s1.visibleText, /Trusted Checkout checks the whole mandate before each payment/i);
    const orderChips = (s1.body.match(/class="order-chip"/g) || []).length;
    assert.equal(orderChips, 10, 'Slide 1 must render 10 purchase items');
  });

  it('Slide 2 weaves all three hooks (repeated spend, familiar supplier, unreadable receipt)', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s2 = slides[1];
    assert.match(s2.visibleText, /€490/);
    assert.match(s2.visibleText, /Atlas Data/i);
    assert.match(s2.visibleText, /Finance/i);
    assert.match(s2.visibleText, /Engineering/i);
  });

  it('Slide 3 includes an inline SVG flow diagram from mandate to evidence', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s3 = slides[2];
    assert.match(s3.body, /<svg\b/i, 'Slide 3 must contain an inline SVG diagram');
    assert.match(s3.visibleText, /Owner mandate/i);
    assert.match(s3.visibleText, /Concordium Agent Registry/i);
    assert.match(s3.visibleText, /Accountability Passport/i);
  });

  it('Slide 4 shows CheapSIM (5 CCD), DriftMobile (7 to 11 CCD), Atlas (8 CCD), Passport, and testnet notice', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s4 = slides[3];
    assert.match(s4.visibleText, /CheapSIM/i);
    assert.match(s4.visibleText, /5 CCD/);
    assert.match(s4.visibleText, /DriftMobile/i);
    assert.match(s4.visibleText, /7 CCD/);
    assert.match(s4.visibleText, /11 CCD/);
    assert.match(s4.visibleText, /Atlas/i);
    assert.match(s4.visibleText, /8 CCD/);
    assert.match(s4.visibleText, /Accountability Passport/i);
    assert.match(s4.visibleText, /testnet/i);
  });

  it('Slide 5 covers first market (APIs, data, browser capacity), expansion note, and labeled McKinsey context', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s5 = slides[4];
    assert.match(s5.visibleText, /APIs/i);
    assert.match(s5.visibleText, /browser capacity/i);
    assert.match(s5.visibleText, /gated commerce/i);
    assert.match(s5.visibleText, /\$3T to \$5T/i);
    assert.match(s5.visibleText, /projected agent-mediated commerce/i);
  });

  it('Slide 6 covers proposed $300/month model and a multi-step roadmap timeline', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s6 = slides[5];
    assert.match(s6.visibleText, /\$300/);
    assert.match(s6.visibleText, /Proposed/i);
    const timelineSteps = (s6.body.match(/class="timeline-step/g) || []).length;
    assert.equal(timelineSteps, 4, 'Slide 6 must include a 4-step roadmap timeline');
  });

  it('Slide 7 presents concise founder Web3 and AI experience with icons', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s7 = slides[6];
    assert.match(s7.visibleText, /Luis Ploennig/);
    assert.match(s7.visibleText, /HFSP Labs/);
    assert.match(s7.visibleText, /Pyminers/);
    assert.match(s7.visibleText, /Indacoin/);
    assert.match(s7.visibleText, /LATOKEN/);
    assert.match(s7.visibleText, /PDVSA Services/);
    assert.match(s7.visibleText, /Feather AI/);
    assert.match(s7.visibleText, /OpenAI/);
    assert.match(s7.visibleText, /Hermes/);
    assert.match(s7.visibleText, /Colosseum Frontier Ideathon/);
    assert.match(s7.body, /<svg\b/i, 'Slide 7 must include crisp SVG symbols');
    assert.doesNotMatch(s7.visibleText, /Lanshire/i);
  });

  it('Slide 8 states the ask for three paid design partners and the exact plain closing line', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s8 = slides[7];
    assert.match(s8.visibleText, /three paid design partners/i);
    assert.match(s8.visibleText, /security review/i);
    assert.match(s8.visibleText, /mainnet pilot/i);
    assert.match(
      s8.visibleText,
      /We have the testnet flow\. We['’]re looking for three teams to use it for real purchases\./
    );
  });
});

describe('Seam 3: Presenter notes word count (240 to 280 words) and companion script', () => {
  it('keeps total timed presenter notes between 240 and 280 spoken words', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const timed = slides.filter((s) => !s.isAppendix);
    let totalWords = 0;
    for (const slide of timed) {
      const words = slide.notes.split(/\s+/).filter(Boolean);
      assert.ok(words.length >= 15, 'Each timed slide needs real presenter notes');
      totalWords += words.length;
    }
    assert.ok(
      totalWords >= 240 && totalWords <= 280,
      `Timed presenter notes must be 240 to 280 words, got ${totalWords}`
    );
  });

  it('ships companion pitch/SCRIPT.md with slide timing cues', () => {
    assert.ok(fs.existsSync(scriptPath), 'pitch/SCRIPT.md must exist');
    const script = fs.readFileSync(scriptPath, 'utf8');
    assert.match(script, /Slide 1/i);
    assert.match(script, /Slide 7/i);
    assert.match(script, /Slide 8/i);
    assert.match(script, /0:00/);
  });
});

describe('Seam 4: Factual guardrails, Trusted Checkout design system, and Anti-AI-slop rules', () => {
  it('enforces anti-slop punctuation and phrasing bans across all slides and notes', () => {
    const html = fs.readFileSync(indexPath, 'utf8');
    const slides = extractSlides(html);
    for (let i = 0; i < slides.length; i += 1) {
      const combined = `${slides[i].visibleText} ${slides[i].notes}`;
      assert.doesNotMatch(combined, /—|–/, `Slide ${i + 1} must not contain em or en dashes`);
      assert.doesNotMatch(combined, /;/, `Slide ${i + 1} must not contain semicolons`);
      assert.doesNotMatch(combined, /•|\||→|->/, `Slide ${i + 1} must not contain bullet dots, pipes, or text arrows`);
      assert.doesNotMatch(
        combined,
        /why it matters:|bottom line:|the takeaway:|here's the thing:|let that sink in|new era|game-changer|unlocking potential|momentum ahead|isn't just|it's not just/i,
        `Slide ${i + 1} contains banned AI-slop phrasing`
      );
    }
  });

  it('enforces Section 14 factual guardrails', () => {
    const html = fs.readFileSync(indexPath, 'utf8');
    const allText = stripTags(html);
    assert.doesNotMatch(allText, /EU AI Act compliant|EU AI Act certified/i);
    assert.doesNotMatch(allText, /production stablecoin live/i);
    assert.doesNotMatch(allText, /paying customers today|10 paying customers/i);
    assert.doesNotMatch(allText, /independently audited/i);
    assert.doesNotMatch(allText, /competitors lack spending controls/i);
    assert.match(allText, /Built on Concordium/);
    assert.match(allText, /mock eSIM/i);
  });

  it('uses Trusted Checkout design tokens, tabular numerals, and reduced-motion support', () => {
    const css = fs.readFileSync(cssPath, 'utf8');
    assert.match(css, /#ffffff/i);
    assert.match(css, /#101828/i);
    assert.match(css, /#2a5bf0/i);
    assert.match(css, /Plus Jakarta Sans/);
    assert.match(css, /tabular-nums/);
    assert.match(css, /prefers-reduced-motion:\s*reduce/);
  });
});
