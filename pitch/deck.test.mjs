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
const brandMarkPath = path.join(__dirname, 'brand-mark.svg');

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

describe('Seam 1: Deck shell, brand mark, controls, navigation, and interactive story steps', () => {
  it('ships runnable index.html, styles.css, deck.js, and brand-mark.svg', () => {
    assert.ok(fs.existsSync(indexPath), 'pitch/index.html must exist');
    assert.ok(fs.existsSync(cssPath), 'pitch/styles.css must exist');
    assert.ok(fs.existsSync(jsPath), 'pitch/deck.js must exist');
    assert.ok(fs.existsSync(brandMarkPath), 'pitch/brand-mark.svg must exist');
    const svg = fs.readFileSync(brandMarkPath, 'utf8');
    assert.match(svg, /<svg\b/i);
    assert.match(svg, /#2A5BF0/i);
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

  it('supports keyboard navigation, bounds clamping, restart, and multi-slide interactive story steps', async () => {
    const { createDeckController } = await import('./deck.js');
    const deck = createDeckController({
      timedCount: 9,
      totalCount: 10,
      stepCounts: { 1: 3, 2: 3 },
    });

    assert.equal(deck.getState().slideIndex, 0);
    assert.equal(deck.formatCounter(), '1 / 9');

    // Slide 0 (Cover) -> Slide 1 (Hook 1)
    deck.next();
    assert.equal(deck.getState().slideIndex, 1);
    assert.equal(deck.getState().stepIndex, 0);
    assert.equal(deck.formatCounter(), '2 / 9');

    // Slide 1 steps 0 -> 1 -> 2 -> 3
    deck.next();
    assert.equal(deck.getState().slideIndex, 1);
    assert.equal(deck.getState().stepIndex, 1);
    deck.next();
    deck.next();
    assert.equal(deck.getState().stepIndex, 3);

    // Next advances to Slide 2 (Hooks 2 & 3 interactive story)
    deck.next();
    assert.equal(deck.getState().slideIndex, 2);
    assert.equal(deck.getState().stepIndex, 0);
    deck.goTo(2, 2);
    assert.equal(deck.getState().stepIndex, 2);

    // End jumps to appendix
    deck.goEnd();
    assert.equal(deck.getState().slideIndex, 9);
    assert.equal(deck.formatCounter(), 'Appendix');

    // Restart returns to cover slide
    deck.restart();
    assert.equal(deck.getState().slideIndex, 0);
    assert.equal(deck.getState().stepIndex, 0);
    assert.equal(deck.formatCounter(), '1 / 9');
  });
});

describe('Seam 2: Cover slide, interactive 3 hooks, SVG flow, demo, market, timeline, founder, ask, and appendix', () => {
  it('contains 10 timed slides (Cover + 8 + Thank You) and 1 appendix slide', () => {
    const html = fs.readFileSync(indexPath, 'utf8');
    const slides = extractSlides(html);
    const timed = slides.filter((s) => !s.isAppendix);
    const appendix = slides.filter((s) => s.isAppendix);
    assert.equal(timed.length, 10, 'Must have 10 timed slides');
    assert.equal(appendix.length, 1, 'Must have 1 appendix slide');
  });

  it('Slide 1 is the Cover slide with Trusted Checkout brand mark, agentic payments, and Concordium positioning', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const cover = slides[0];
    assert.match(cover.visibleText, /Trusted Checkout/);
    assert.match(cover.visibleText, /agentic payments/i);
    assert.match(cover.visibleText, /Built on Concordium/);
    assert.match(cover.body, /brand-mark/i);
  });

  it('Slide 2 presents interactive Hook 1 (€490 repeated buys) with 10 orders, play-once steps, and no replay button', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s2 = slides[1];
    assert.match(s2.attrs, /data-steps="3"/);
    assert.match(s2.visibleText, /Illustrative scenario/i);
    assert.match(s2.visibleText, /€49/);
    assert.match(s2.visibleText, /Trusted Checkout checks the whole mandate before each payment/i);
    assert.match(s2.body, /data-story-step=/);
    assert.doesNotMatch(s2.body, /data-control="autoplay-slide"/);
    const orderChips = (s2.body.match(/class="order-chip"/g) || []).length;
    assert.equal(orderChips, 10, 'Slide 2 must render 10 purchase items');
  });

  it('Slide 3 presents clear Hook 2 (Atlas Data copycat) and Hook 3 (missing proof to passport) with no replay button', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s3 = slides[2];
    assert.match(s3.attrs, /data-steps="3"/);
    assert.match(s3.body, /data-story-step=/);
    assert.doesNotMatch(s3.body, /data-control="autoplay-slide"/);
    assert.match(s3.visibleText, /Atlas Data/i);
    assert.match(s3.visibleText, /Finance/i);
    assert.match(s3.visibleText, /Engineering/i);
    assert.match(s3.visibleText, /Accountability Passport/i);
  });

  it('Slide 4 includes an inline SVG flow diagram with Concordium ID zero-knowledge gate before price', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s4 = slides[3];
    assert.match(s4.body, /<svg\b/i, 'Slide 4 must contain an inline SVG diagram');
    assert.match(s4.visibleText, /Owner mandate/i);
    assert.match(s4.visibleText, /Concordium Agent Registry/i);
    assert.match(s4.visibleText, /Accountability Passport/i);
    assert.match(s4.notes, /zero-knowledge/i);
  });

  it('Slide 5 shows CheapSIM (5 CCD), DriftMobile (7 to 11 CCD), Atlas (8 CCD), Passport, and testnet notice', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s5 = slides[4];
    assert.match(s5.visibleText, /CheapSIM/i);
    assert.match(s5.visibleText, /5 CCD/);
    assert.match(s5.visibleText, /DriftMobile/i);
    assert.match(s5.visibleText, /7 CCD/);
    assert.match(s5.visibleText, /11 CCD/);
    assert.match(s5.visibleText, /Atlas/i);
    assert.match(s5.visibleText, /8 CCD/);
    assert.match(s5.visibleText, /Accountability Passport/i);
    assert.match(s5.visibleText, /testnet/i);
  });

  it('Slide 6 focuses cleanly on first market (APIs, data, browser capacity), 18+ Stripe-restricted moat, and 3-spin orbits', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s6 = slides[5];
    const css = fs.readFileSync(cssPath, 'utf8');
    assert.match(s6.visibleText, /APIs/i);
    assert.match(s6.visibleText, /browser capacity/i);
    assert.match(s6.visibleText, /gated commerce/i);
    assert.match(s6.visibleText, /18\+/);
    assert.match(s6.visibleText, /Stripe/i);
    assert.match(s6.visibleText, /prospective/i);
    assert.doesNotMatch(s6.body, /data-control="toggle-orbits"/);
    assert.match(css, /tcOrbitCW\s+\d+s\s+linear\s+3\s+forwards/);
    assert.match(css, /tcOrbitCCW\s+\d+s\s+linear\s+3\s+forwards/);
    assert.doesNotMatch(s6.visibleText, /\$3T to \$5T/i, 'McKinsey macro stat belongs in Appendix, not Slide 6');
  });

  it('Slide 7 covers proposed $300/month model, fast integration advantages, and a 4-step roadmap timeline', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s7 = slides[6];
    assert.match(s7.visibleText, /\$300/);
    assert.match(s7.visibleText, /Proposed/i);
    assert.match(s7.visibleText, /TypeScript SDK/i);
    assert.match(s7.visibleText, /Zero custom contracts/i);
    assert.match(s7.visibleText, /Sponsored gas/i);
    const timelineSteps = (s7.body.match(/class="timeline-step/g) || []).length;
    assert.equal(timelineSteps, 4, 'Slide 7 must include a 4-step roadmap timeline');
  });

  it('Slide 8 presents concise relevant founder Web3 and AI experience with brand symbols', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s8 = slides[7];
    assert.match(s8.visibleText, /Luis Ploennig/);
    assert.match(s8.visibleText, /HFSP Labs/);
    assert.match(s8.visibleText, /Pyminers/);
    assert.match(s8.visibleText, /Indacoin/);
    assert.match(s8.visibleText, /Feather AI/);
    assert.match(s8.visibleText, /OpenAI|ChatGPT/);
    assert.match(s8.visibleText, /Hermes/);
    assert.match(s8.visibleText, /Colosseum Frontier Ideathon/);
    assert.match(s8.body, /luis-profile\.jpg/);
    assert.ok(fs.existsSync(path.join(__dirname, 'luis-profile.jpg')), 'pitch/luis-profile.jpg must exist');
    assert.match(s8.body, /logos\/solana\.svg/);
    assert.match(s8.body, /logos\/openai\.png/);
    assert.doesNotMatch(s8.visibleText, /PDVSA|procurement|Lanshire/i);
  });

  it('Slide 9 states the ask for three paid design partners and the exact plain closing line', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s9 = slides[8];
    assert.match(s9.visibleText, /three paid design partners/i);
    assert.match(s9.visibleText, /security review/i);
    assert.match(s9.visibleText, /mainnet pilot/i);
    assert.match(
      s9.visibleText,
      /We have the testnet flow\. We['’]re looking for three teams to use it for real purchases\./
    );
  });

  it('Slide 10 is a clean Thank You slide with the Trusted Checkout logo before the appendix', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const s10 = slides[9];
    assert.equal(s10.isAppendix, false);
    assert.match(s10.visibleText, /Thank you/i);
    assert.match(s10.visibleText, /Built on Concordium/i);
    assert.match(s10.body, /brand-mark\.svg/);
  });
});

describe('Seam 3: Presenter notes word count (240 to 280 words) and Higgsfield-ready script', () => {
  it('keeps total timed presenter notes in the under-3-minute natural script range (330 to 400 words)', () => {
    const slides = extractSlides(fs.readFileSync(indexPath, 'utf8'));
    const timed = slides.filter((s) => !s.isAppendix);
    let totalWords = 0;
    for (const slide of timed) {
      const words = slide.notes.split(/\s+/).filter(Boolean);
      assert.ok(words.length >= 25, 'Each timed slide needs natural presenter notes');
      totalWords += words.length;
    }
    assert.ok(
      totalWords >= 330 && totalWords <= 400,
      `Timed presenter notes must be 330 to 400 words (under 3 minutes), got ${totalWords}`
    );
  });

  it('ships companion pitch/SCRIPT.md with slide timing cues and Higgsfield storyboard blocks', () => {
    assert.ok(fs.existsSync(scriptPath), 'pitch/SCRIPT.md must exist');
    const script = fs.readFileSync(scriptPath, 'utf8');
    assert.match(script, /Slide 1/i);
    assert.match(script, /Slide 9/i);
    assert.match(script, /Higgsfield/i);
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
