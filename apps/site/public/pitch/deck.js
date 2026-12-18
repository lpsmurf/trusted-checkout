export function createDeckController({ timedCount = 7, totalCount = 8, stepCounts = {} } = {}) {
  let slideIndex = 0;
  let stepIndex = 0;
  let notesOpen = false;
  const listeners = new Set();

  function maxStepFor(index) {
    return stepCounts[index] ?? 0;
  }

  function notify() {
    const state = getState();
    for (const fn of listeners) fn(state);
  }

  function getState() {
    return {
      slideIndex,
      stepIndex,
      maxStep: maxStepFor(slideIndex),
      notesOpen,
      timedCount,
      totalCount,
      isAppendix: slideIndex >= timedCount,
      counterText: formatCounter(),
    };
  }

  function formatCounter() {
    if (slideIndex >= timedCount) return 'Appendix';
    return `${slideIndex + 1} / ${timedCount}`;
  }

  function goTo(index, step = 0) {
    const clampedSlide = Math.max(0, Math.min(totalCount - 1, index));
    const clampedStep = Math.max(0, Math.min(maxStepFor(clampedSlide), step));
    slideIndex = clampedSlide;
    stepIndex = clampedStep;
    notify();
  }

  function next() {
    const maxStep = maxStepFor(slideIndex);
    if (stepIndex < maxStep) {
      stepIndex += 1;
      notify();
      return;
    }
    if (slideIndex < totalCount - 1) {
      slideIndex += 1;
      stepIndex = 0;
      notify();
    }
  }

  function prev() {
    if (stepIndex > 0) {
      stepIndex -= 1;
      notify();
      return;
    }
    if (slideIndex > 0) {
      slideIndex -= 1;
      stepIndex = maxStepFor(slideIndex);
      notify();
    }
  }

  function goStart() {
    goTo(0, 0);
  }

  function goEnd() {
    goTo(totalCount - 1, maxStepFor(totalCount - 1));
  }

  function restart() {
    goTo(0, 0);
  }

  function toggleNotes(force) {
    notesOpen = typeof force === 'boolean' ? force : !notesOpen;
    notify();
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  return {
    getState,
    formatCounter,
    goTo,
    next,
    prev,
    goStart,
    goEnd,
    restart,
    toggleNotes,
    subscribe,
  };
}

function mountBrowserDeck() {
  if (typeof document === 'undefined') return;
  const stage = document.querySelector('[data-role="stage"]');
  const slides = Array.from(document.querySelectorAll('[data-slide]'));
  if (!stage || slides.length === 0) return;

  const timedSlides = slides.filter((el) => el.dataset.slideType !== 'appendix');
  const stepCounts = {};
  slides.forEach((el, idx) => {
    const maxStep = Number(el.dataset.steps || '0');
    if (maxStep > 0) stepCounts[idx] = maxStep;
  });

  const controller = createDeckController({
    timedCount: timedSlides.length,
    totalCount: slides.length,
    stepCounts,
  });

  const counterEl = document.querySelector('[data-role="counter"]');
  const progressBarEl = document.querySelector('[data-role="progress-bar"]');
  const notesPanelEl = document.querySelector('[data-role="notes-panel"]');
  const notesTextEl = document.querySelector('[data-role="notes-text"]');
  const notesMetaEl = document.querySelector('[data-role="notes-meta"]');
  const prevBtn = document.querySelector('[data-control="prev"]');
  const nextBtn = document.querySelector('[data-control="next"]');
  const restartBtn = document.querySelector('[data-control="restart"]');
  const fullscreenBtn = document.querySelector('[data-control="fullscreen"]');
  const notesBtn = document.querySelector('[data-control="notes"]');
  const stageShell = document.querySelector('[data-role="stage-shell"]');

  function updateStageScale() {
    if (!stageShell) return;
    const rect = stageShell.getBoundingClientRect();
    const scale = Math.min(rect.width / 1280, rect.height / 720);
    stage.style.transform = `scale(${Math.max(0.2, scale)})`;
  }

  let autoplayTimer = null;
  let lastAutoplayedSlide = -1;

  function stopAutoplay() {
    if (autoplayTimer) {
      clearInterval(autoplayTimer);
      autoplayTimer = null;
    }
    document.querySelectorAll('[data-control="autoplay-slide"]').forEach((btn) => {
      btn.textContent = 'Replay';
    });
  }

  function startAutoplayForSlide(slideIdx, triggerBtn) {
    stopAutoplay();
    const maxStep = stepCounts[slideIdx] ?? 0;
    if (maxStep <= 0) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      controller.goTo(slideIdx, maxStep);
      return;
    }
    controller.goTo(slideIdx, 0);
    if (triggerBtn) triggerBtn.textContent = 'Playing...';
    let current = 0;
    autoplayTimer = setInterval(() => {
      current += 1;
      controller.goTo(slideIdx, current);
      if (current >= maxStep) {
        stopAutoplay();
      }
    }, 1500);
  }

  function render(state) {
    slides.forEach((slideEl, idx) => {
      const isCurrent = idx === state.slideIndex;
      slideEl.classList.toggle('is-current', isCurrent);
      slideEl.setAttribute('aria-hidden', isCurrent ? 'false' : 'true');
      if (isCurrent) {
        slideEl.dataset.step = String(state.stepIndex);
        updateSlideReveals(slideEl, state.stepIndex);
      }
    });

    if (counterEl) {
      counterEl.textContent = state.counterText;
    }

    if (progressBarEl) {
      const ratio = state.isAppendix
        ? 100
        : ((state.slideIndex + 1) / state.timedCount) * 100;
      progressBarEl.style.width = `${ratio}%`;
    }

    if (prevBtn) {
      prevBtn.disabled = state.slideIndex === 0 && state.stepIndex === 0;
    }
    if (nextBtn) {
      nextBtn.disabled =
        state.slideIndex === state.totalCount - 1 && state.stepIndex === state.maxStep;
    }

    const activeSlide = slides[state.slideIndex];
    const noteSource = activeSlide?.querySelector('[data-role="slide-notes"]');
    if (notesTextEl) {
      notesTextEl.textContent = noteSource ? noteSource.textContent.trim() : '';
    }
    if (notesMetaEl) {
      const cue = activeSlide?.dataset.timing || '';
      const words = noteSource
        ? noteSource.textContent.trim().split(/\s+/).filter(Boolean).length
        : 0;
      notesMetaEl.textContent = cue ? `${cue}, ${words} words` : `${words} words`;
    }

    if (notesPanelEl) {
      notesPanelEl.hidden = !state.notesOpen;
    }
    if (notesBtn) {
      notesBtn.setAttribute('aria-expanded', state.notesOpen ? 'true' : 'false');
    }

    const hashTarget = state.isAppendix ? '#appendix' : `#${state.slideIndex + 1}`;
    if (window.location.hash !== hashTarget) {
      history.replaceState(null, '', hashTarget);
    }

    // Automatically play interactive sequence when arriving on a stepped slide
    if (
      state.slideIndex !== lastAutoplayedSlide &&
      state.stepIndex === 0 &&
      (stepCounts[state.slideIndex] ?? 0) > 0
    ) {
      lastAutoplayedSlide = state.slideIndex;
      const playBtn = activeSlide?.querySelector('[data-control="autoplay-slide"]');
      setTimeout(() => {
        if (controller.getState().slideIndex === state.slideIndex && controller.getState().stepIndex === 0) {
          startAutoplayForSlide(state.slideIndex, playBtn);
        }
      }, 450);
    } else if (state.slideIndex !== lastAutoplayedSlide) {
      stopAutoplay();
      lastAutoplayedSlide = state.slideIndex;
    }

    requestAnimationFrame(updateStageScale);
  }

  function updateSlideReveals(slideEl, stepIndex) {
    const items = slideEl.querySelectorAll('[data-reveal-step]');
    items.forEach((item) => {
      const needed = Number(item.dataset.revealStep || '0');
      item.classList.toggle('is-visible', stepIndex >= needed);
    });

    const exactPanels = slideEl.querySelectorAll('[data-story-scene]');
    exactPanels.forEach((panel) => {
      const steps = (panel.dataset.storyScene || '')
        .split(',')
        .map((s) => Number(s.trim()));
      const active = steps.includes(stepIndex);
      panel.classList.toggle('is-active', active);
      panel.hidden = !active;
    });

    const beatButtons = slideEl.querySelectorAll('[data-story-step]');
    beatButtons.forEach((btn) => {
      const target = Number(btn.dataset.storyStep || '0');
      const isCurrent = target === stepIndex;
      btn.classList.toggle('is-active', isCurrent);
      btn.setAttribute('aria-pressed', isCurrent ? 'true' : 'false');
    });

    // Hook 1 running total readout
    const totalEl = slideEl.querySelector('[data-role="scenario-total"]');
    const countEl = slideEl.querySelector('[data-role="scenario-count"]');
    const statusEl = slideEl.querySelector('[data-role="scenario-status"]');
    if (totalEl && countEl && statusEl) {
      if (stepIndex === 0) {
        totalEl.textContent = '€0';
        countEl.textContent = '0 of 10 orders';
        statusEl.textContent = 'Waiting for mandate check';
        statusEl.dataset.tone = 'neutral';
      } else if (stepIndex === 1) {
        totalEl.textContent = '€245';
        countEl.textContent = '5 of 10 orders';
        statusEl.textContent = 'Every order under €50';
        statusEl.dataset.tone = 'warn';
      } else {
        totalEl.textContent = '€490';
        countEl.textContent = '10 of 10 orders';
        statusEl.textContent = 'Budget exhausted';
        statusEl.dataset.tone = 'refused';
      }
    }
  }

  controller.subscribe(render);

  // Interactive story-beat buttons and Replay button inside slides
  slides.forEach((slideEl, slideIdx) => {
    const buttons = slideEl.querySelectorAll('[data-story-step]');
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        stopAutoplay();
        const targetStep = Number(btn.dataset.storyStep || '0');
        controller.goTo(slideIdx, targetStep);
      });
    });

    const playBtn = slideEl.querySelector('[data-control="autoplay-slide"]');
    playBtn?.addEventListener('click', () => {
      if (autoplayTimer) {
        stopAutoplay();
      } else {
        startAutoplayForSlide(slideIdx, playBtn);
      }
    });
  });

  const orbitToggleBtn = document.querySelector('[data-control="toggle-orbits"]');
  const solarGridEl = document.querySelector('.solar-grid');
  orbitToggleBtn?.addEventListener('click', () => {
    if (!solarGridEl) return;
    const paused = solarGridEl.classList.toggle('is-paused');
    orbitToggleBtn.textContent = paused ? 'Resume orbits' : 'Pause orbits';
    orbitToggleBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');
  });

  prevBtn?.addEventListener('click', () => {
    stopAutoplay();
    controller.prev();
  });
  nextBtn?.addEventListener('click', () => {
    stopAutoplay();
    controller.next();
  });
  restartBtn?.addEventListener('click', () => {
    stopAutoplay();
    lastAutoplayedSlide = -1;
    controller.restart();
  });
  notesBtn?.addEventListener('click', () => controller.toggleNotes());

  fullscreenBtn?.addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen may be blocked by browser policy
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const tag = event.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    switch (event.code) {
      case 'ArrowRight':
      case 'PageDown':
      case 'Space':
        event.preventDefault();
        stopAutoplay();
        if (event.shiftKey) {
          controller.goTo(controller.getState().slideIndex + 1, 0);
        } else {
          controller.next();
        }
        break;
      case 'ArrowLeft':
      case 'PageUp':
        event.preventDefault();
        stopAutoplay();
        if (event.shiftKey) {
          controller.goTo(controller.getState().slideIndex - 1, 0);
        } else {
          controller.prev();
        }
        break;
      case 'Home':
        event.preventDefault();
        stopAutoplay();
        lastAutoplayedSlide = -1;
        controller.goStart();
        break;
      case 'End':
        event.preventDefault();
        stopAutoplay();
        controller.goEnd();
        break;
      case 'KeyR':
        event.preventDefault();
        stopAutoplay();
        lastAutoplayedSlide = -1;
        controller.restart();
        break;
      case 'KeyN':
        event.preventDefault();
        controller.toggleNotes();
        break;
      case 'KeyF':
        event.preventDefault();
        fullscreenBtn?.click();
        break;
      case 'Escape':
        if (controller.getState().notesOpen) {
          controller.toggleNotes(false);
        }
        break;
      default:
        break;
    }
  });

  window.addEventListener('resize', updateStageScale);
  document.addEventListener('fullscreenchange', () => {
    if (fullscreenBtn) {
      fullscreenBtn.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
    }
    requestAnimationFrame(updateStageScale);
  });

  // Restore from URL hash if present
  const hash = window.location.hash.replace('#', '').trim().toLowerCase();
  if (hash === 'appendix') {
    controller.goTo(slides.length - 1, 0);
  } else if (/^\d+$/.test(hash)) {
    const parsed = Number(hash) - 1;
    controller.goTo(parsed, 0);
  } else {
    render(controller.getState());
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountBrowserDeck);
  } else {
    mountBrowserDeck();
  }
}
