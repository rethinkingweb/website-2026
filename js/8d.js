/* ─────────────────────────────────────────────
   RethinkingWeb — 8D Problem-Solving Report Builder
   js/8d.js — nav, builder state, validation, persistence, report
───────────────────────────────────────────── */

document.addEventListener('DOMContentLoaded', () => {

  /* ══════════════════════════════
     1. NAV — scroll behaviour
  ══════════════════════════════ */
  const nav = document.getElementById('nav');
  if (nav) {
    const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 40);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* ══════════════════════════════
     2. MOBILE NAV
  ══════════════════════════════ */
  const burger    = document.getElementById('navBurger');
  const mobileNav = document.getElementById('mobileNav');
  const closeBtn  = document.getElementById('mobileClose');
  const overlay   = document.getElementById('navOverlay');

  if (burger && mobileNav) {
    const openNav = () => {
      mobileNav.classList.add('open');
      if (overlay) overlay.classList.add('active');
      document.body.style.overflow = 'hidden';
      burger.setAttribute('aria-expanded', 'true');
      mobileNav.setAttribute('aria-hidden', 'false');
    };
    const closeNav = () => {
      mobileNav.classList.remove('open');
      if (overlay) overlay.classList.remove('active');
      document.body.style.overflow = '';
      burger.setAttribute('aria-expanded', 'false');
      mobileNav.setAttribute('aria-hidden', 'true');
    };
    burger.addEventListener('click', openNav);
    if (closeBtn) closeBtn.addEventListener('click', closeNav);
    if (overlay)  overlay.addEventListener('click', closeNav);
    mobileNav.querySelectorAll('a').forEach(a => a.addEventListener('click', closeNav));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeNav(); });
  }

  /* ══════════════════════════════
     3. MOBILE ACCORDION
  ══════════════════════════════ */
  document.querySelectorAll('.mob-accordion__btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const accordion = btn.closest('.mob-accordion');
      const panel     = accordion.querySelector('.mob-accordion__panel');
      const isOpen    = accordion.classList.contains('open');
      document.querySelectorAll('.mob-accordion').forEach(a => {
        a.classList.remove('open');
        a.querySelector('.mob-accordion__btn').setAttribute('aria-expanded', 'false');
        const p = a.querySelector('.mob-accordion__panel');
        if (p) p.style.maxHeight = null;
      });
      if (!isOpen) {
        accordion.classList.add('open');
        btn.setAttribute('aria-expanded', 'true');
        if (panel) panel.style.maxHeight = panel.scrollHeight + 'px';
      }
    });
  });

  /* ══════════════════════════════
     4. DESKTOP DROPDOWNS
  ══════════════════════════════ */
  document.querySelectorAll('.nav__dropdown').forEach(dd => {
    let leaveTimer = null;
    dd.addEventListener('mouseenter', () => {
      if (window.innerWidth > 1024) {
        clearTimeout(leaveTimer);
        document.querySelectorAll('.nav__dropdown').forEach(o => o !== dd && o.classList.remove('active'));
        dd.classList.add('active');
      }
    });
    dd.addEventListener('mouseleave', () => {
      if (window.innerWidth > 1024) {
        leaveTimer = setTimeout(() => dd.classList.remove('active'), 180);
      }
    });
    dd.querySelector('.nav__link')?.addEventListener('click', e => {
      if (window.innerWidth <= 1024) {
        e.preventDefault();
        const isOpen = dd.classList.contains('active');
        document.querySelectorAll('.nav__dropdown').forEach(o => o.classList.remove('active'));
        if (!isOpen) dd.classList.add('active');
      }
    });
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('.nav__dropdown')) {
      document.querySelectorAll('.nav__dropdown').forEach(dd => dd.classList.remove('active'));
    }
  });

  /* ══════════════════════════════
     5. SCROLL REVEAL — method + why cards
  ══════════════════════════════ */
  if ('IntersectionObserver' in window) {
    const revObs = new IntersectionObserver((entries) => {
      entries.forEach((entry, i) => {
        if (entry.isIntersecting) {
          setTimeout(() => {
            entry.target.style.opacity   = '1';
            entry.target.style.transform = 'translateY(0)';
          }, i * 70);
          revObs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });
    document.querySelectorAll('.e8d-dcard, .e8d-why-card, .e8d-faq__item').forEach(card => {
      card.style.opacity    = '0';
      card.style.transform  = 'translateY(20px)';
      card.style.transition = 'opacity 0.5s ease, transform 0.5s ease, box-shadow var(--trans), border-color var(--trans)';
      revObs.observe(card);
    });
  }

  /* ══════════════════════════════
     6. FAQ ACCORDION
  ══════════════════════════════ */
  document.querySelectorAll('.e8d-faq__q').forEach(q => {
    q.addEventListener('click', () => {
      const item = q.closest('.e8d-faq__item');
      const wasOpen = item.classList.contains('open');
      document.querySelectorAll('.e8d-faq__item').forEach(other => {
        other.classList.remove('open');
        other.querySelector('.e8d-faq__q').setAttribute('aria-expanded', 'false');
      });
      if (!wasOpen) {
        item.classList.add('open');
        q.setAttribute('aria-expanded', 'true');
      }
    });
  });

  /* ══════════════════════════════
     6b. OFFSET-AWARE SMOOTH SCROLLING
     Hero CTAs, step chips, prev/next and the report jump all land
     clear of the fixed nav and — inside the builder — the sticky
     progress toolbar, so destination headings stay fully visible.
  ══════════════════════════════ */
  function smoothScrollTo(target) {
    if (!target) return;
    const rect = target.getBoundingClientRect();
    let offset = 88; /* fixed nav height + clearance */
    const toolbar = document.getElementById('e8dToolbar');
    if (toolbar) {
      const tbRect = toolbar.getBoundingClientRect();
      const stuck  = tbRect.top <= 78 && tbRect.bottom > 0;
      const tbDocTop    = tbRect.top + window.scrollY - (stuck ? 74 : 0);
      const targetDocTop = rect.top + window.scrollY;
      /* Only when the destination sits at/below the toolbar's position
         can the toolbar be pinned over it — then reserve its height. */
      if (targetDocTop >= tbDocTop - 8) offset += toolbar.offsetHeight + 20;
    }
    window.scrollTo({ top: Math.max(0, rect.top + window.scrollY - offset), behavior: 'smooth' });
  }

  document.querySelectorAll('.e8d-hero__ctas a[href^="#"]').forEach(a => {
    a.addEventListener('click', e => {
      const hash = a.getAttribute('href');
      const target = document.getElementById(hash.slice(1));
      if (!target) return;
      e.preventDefault();
      smoothScrollTo(target);
      history.replaceState(null, '', hash);
    });
  });

  /* ══════════════════════════════════════════════════════════
     7. BUILDER — state, binding, dynamic rows, validation,
        progress, persistence, import/export, report
  ══════════════════════════════════════════════════════════ */

  const STORAGE_KEY = 'rtw-8d-report';
  const STEP_LABELS = ['Prepare', 'Team', 'Problem', 'Contain', 'Root cause', 'Actions', 'Verify', 'Prevent', 'Close'];

  const blankState = () => ({
    d0: { title: '', owner: '', trigger: '', severity: 'Moderate', opened: '', target: '', symptom: '' },
    d1: { champion: '', lead: '', members: [{ name: '', role: '', dept: '' }] },
    d2: { isText: '', isNotText: '', units: '', rate: '', unitCost: '', hours: '', hourlyRate: '', escaped: false },
    d3: { strategy: '', actions: [{ action: '', owner: '', date: '', status: 'Planned' }] },
    d4: { whys: [''], rootCause: '', escapePoint: '', evidence: '' },
    d5: { selectionNote: '', actions: [{ action: '', owner: '', due: '', status: 'Planned' }] },
    d6: { implemented: '', method: '', result: '', withdrawn: '', verified: false },
    d7: { updates: [{ item: '', owner: '' }], readAcross: '' },
    d8: { lessons: '', recognition: '', signoff: '', closed: '' }
  });

  let state = blankState();

  /* helpers */
  const $  = (sel, root) => (root || document).querySelector(sel);
  const fmtUSD = n => '$' + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const esc = s => String(s == null ? '' : s);

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  /* toast */
  const toastEl = document.getElementById('e8dToast');
  let toastTimer = null;
  function toast(msg, isErr) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.toggle('toast--err', !!isErr);
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 3400);
  }

  /* ── persistence ── */
  let saveTimer = null;
  function persist(silent) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        if (!silent) toast('Report saved in this browser.');
      } catch (err) {
        toast('Could not save locally — storage unavailable.', true);
      }
    }, silent ? 600 : 0);
  }

  function hydrateStaticInputs() {
    document.querySelectorAll('[data-bind]').forEach(input => {
      const path = input.dataset.bind.split('.');
      let val = state;
      for (const key of path) val = val ? val[key] : undefined;
      if (input.type === 'checkbox') input.checked = !!val;
      else input.value = val == null ? '' : val;
    });
  }

  function bindStaticInputs() {
    document.querySelectorAll('[data-bind]').forEach(input => {
      const handler = () => {
        const path = input.dataset.bind.split('.');
        let target = state;
        for (let i = 0; i < path.length - 1; i++) target = target[path[i]];
        target[path[path.length - 1]] = input.type === 'checkbox' ? input.checked : input.value;
        if (path[0] === 'd2') updateCalc();
        refresh();
        persist(true);
      };
      input.addEventListener('input',  handler);
      input.addEventListener('change', handler);
    });
  }

  /* ── dynamic row renderers ── */
  function makeRemoveBtn(onRemove) {
    const btn = el('button', 'e8d-row__remove', null);
    btn.type = 'button';
    btn.title = 'Remove this row';
    btn.setAttribute('aria-label', 'Remove row');
    const icon = el('i', 'fas fa-trash-can'); btn.appendChild(icon);
    btn.addEventListener('click', onRemove);
    return btn;
  }

  function makeCell(value, placeholder, onInput) {
    const input = el('input'); input.type = 'text';
    input.value = esc(value); input.placeholder = placeholder || '';
    input.addEventListener('input', onInput);
    return input;
  }

  function makeSelect(options, value, onInput) {
    const sel = el('select');
    options.forEach(o => {
      const opt = el('option', null, o);
      opt.value = o;
      sel.appendChild(opt);
    });
    sel.value = value || options[0];
    sel.addEventListener('change', onInput);
    return sel;
  }

  function renderList(containerId, rows, rowClass, buildCells, countsId, singular, blankRow) {
    const box = document.getElementById(containerId);
    if (!box) return;
    box.innerHTML = '';
    rows.forEach((row, i) => {
      const wrap = el('div', 'e8d-row ' + rowClass);
      buildCells(wrap, row, i);
      wrap.appendChild(makeRemoveBtn(() => {
        if (rows.length > 1) {
          rows.splice(i, 1);
        } else {
          rows.length = 0;
          rows.push(blankRow());
        }
        rerenderLists();
        refresh();
        persist(true);
      }));
      box.appendChild(wrap);
    });
    const count = document.getElementById(countsId);
    if (count) count.textContent = rows.filter(r => Object.values(r).some(v => String(v || '').trim())).length + ' ' + singular;
  }

  function rerenderLists() {
    /* D1 members */
    state.d1.members = state.d1.members.filter(m => m && typeof m === 'object');
    if (!state.d1.members.length) state.d1.members = [{ name: '', role: '', dept: '' }];
    renderList('e8d-team-rows', state.d1.members, 'e8d-row--member', (wrap, row, i) => {
      wrap.appendChild(makeCell(row.name, 'Name', e => { state.d1.members[i].name = e.target.value; onRowEdit(); }));
      wrap.appendChild(makeCell(row.role, 'Role in the team', e => { state.d1.members[i].role = e.target.value; onRowEdit(); }));
      wrap.appendChild(makeCell(row.dept, 'Function / dept', e => { state.d1.members[i].dept = e.target.value; onRowEdit(); }));
    }, 'e8d-team-count', 'members', () => ({ name: '', role: '', dept: '' }));

    /* D3 containment actions */
    if (!state.d3.actions.length) state.d3.actions = [{ action: '', owner: '', date: '', status: 'Planned' }];
    renderList('e8d-contain-rows', state.d3.actions, '', (wrap, row, i) => {
      wrap.appendChild(makeCell(row.action, 'Containment action', e => { state.d3.actions[i].action = e.target.value; onRowEdit(); }));
      wrap.appendChild(makeCell(row.owner, 'Owner', e => { state.d3.actions[i].owner = e.target.value; onRowEdit(); }));
      const date = el('input'); date.type = 'date'; date.value = esc(row.date);
      date.addEventListener('change', e => { state.d3.actions[i].date = e.target.value; });
      wrap.appendChild(date);
      wrap.appendChild(makeSelect(['Planned', 'In effect', 'Verified'], row.status, e => { state.d3.actions[i].status = e.target.value; onRowEdit(); }));
    }, 'e8d-contain-count', 'actions', () => ({ action: '', owner: '', date: '', status: 'Planned' }));

    /* D5 corrective actions */
    if (!state.d5.actions.length) state.d5.actions = [{ action: '', owner: '', due: '', status: 'Planned' }];
    renderList('e8d-ca-rows', state.d5.actions, '', (wrap, row, i) => {
      wrap.appendChild(makeCell(row.action, 'Permanent corrective action', e => { state.d5.actions[i].action = e.target.value; onRowEdit(); }));
      wrap.appendChild(makeCell(row.owner, 'Owner', e => { state.d5.actions[i].owner = e.target.value; onRowEdit(); }));
      const due = el('input'); due.type = 'date'; due.value = esc(row.due);
      due.addEventListener('change', e => { state.d5.actions[i].due = e.target.value; });
      wrap.appendChild(due);
      wrap.appendChild(makeSelect(['Planned', 'In progress', 'Implemented', 'Verified'], row.status, e => { state.d5.actions[i].status = e.target.value; onRowEdit(); }));
    }, 'e8d-ca-count', 'actions', () => ({ action: '', owner: '', due: '', status: 'Planned' }));

    /* D7 system updates */
    if (!state.d7.updates.length) state.d7.updates = [{ item: '', owner: '' }];
    renderList('e8d-prev-rows', state.d7.updates, 'e8d-row--prev', (wrap, row, i) => {
      wrap.appendChild(makeCell(row.item, 'System / document updated (work instruction, control, spec…)', e => { state.d7.updates[i].item = e.target.value; onRowEdit(); }));
      wrap.appendChild(makeCell(row.owner, 'Owner', e => { state.d7.updates[i].owner = e.target.value; onRowEdit(); }));
    }, 'e8d-prev-count', 'updates', () => ({ item: '', owner: '' }));

    /* D4 5-Why chain */
    renderWhys();
  }

  function renderWhys() {
    const box = document.getElementById('e8d-whys');
    if (!box) return;
    box.innerHTML = '';
    state.d4.whys.forEach((why, i) => {
      const row   = el('div', 'e8d-whyrow');
      const num   = el('span', 'e8d-why__num', String(i + 1));
      const body  = el('div', 'e8d-why__body');
      const label = el('label', 'e8d-why__label', i === 0 ? 'Why 1 — why did the symptom occur?' : 'Why ' + (i + 1) + ' — why did that happen?');
      const input = makeCell(why, 'Because…', e => {
        state.d4.whys[i] = e.target.value;
        updateWhyCount();
        persist(true);
      });
      body.appendChild(label);
      body.appendChild(input);
      row.appendChild(num);
      row.appendChild(body);
      row.appendChild(makeRemoveBtn(() => {
        if (state.d4.whys.length > 1) state.d4.whys.splice(i, 1);
        renderWhys(); updateWhyCount(); refresh(); persist(true);
      }));
      box.appendChild(row);
    });
    updateWhyCount();
    syncWhyButton();
  }

  /* Button visibility is always derived from the live entry count:
     shown for 1–4 questions, hidden at exactly five — recalculated
     after every add and every delete, so removal from five restores it. */
  const whyAddBtn = document.getElementById('e8d-why-add');
  function syncWhyButton() {
    if (whyAddBtn) whyAddBtn.hidden = state.d4.whys.length >= 5;
  }

  function updateWhyCount() {
    const n = state.d4.whys.filter(w => String(w || '').trim()).length;
    const counter = document.getElementById('e8d-why-count');
    if (counter) counter.textContent = n + ' of 5 answered';
  }

  function onRowEdit() {
    /* refresh counters + progress without rebuilding the row being typed in */
    ['e8d-team-count|members', 'e8d-contain-count|actions', 'e8d-ca-count|actions', 'e8d-prev-count|updates'].forEach(pair => {
      const [id, noun] = pair.split('|');
      const rows =
        id === 'e8d-team-count'  ? state.d1.members :
        id === 'e8d-contain-count' ? state.d3.actions :
        id === 'e8d-ca-count'       ? state.d5.actions :
                                      state.d7.updates;
      const counter = document.getElementById(id);
      if (counter) counter.textContent = rows.filter(r => Object.values(r).some(v => String(v || '').trim())).length + ' ' + noun;
    });
    refresh();
    persist(true);
  }

  /* add-row buttons */
  document.getElementById('e8d-team-add')?.addEventListener('click', () => {
    state.d1.members.push({ name: '', role: '', dept: '' });
    rerenderLists();
    focusLastRowInput('e8d-team-rows');
  });
  document.getElementById('e8d-contain-add')?.addEventListener('click', () => {
    state.d3.actions.push({ action: '', owner: '', date: '', status: 'Planned' });
    rerenderLists();
    focusLastRowInput('e8d-contain-rows');
  });
  document.getElementById('e8d-ca-add')?.addEventListener('click', () => {
    state.d5.actions.push({ action: '', owner: '', due: '', status: 'Planned' });
    rerenderLists();
    focusLastRowInput('e8d-ca-rows');
  });
  document.getElementById('e8d-prev-add')?.addEventListener('click', () => {
    state.d7.updates.push({ item: '', owner: '' });
    rerenderLists();
    focusLastRowInput('e8d-prev-rows');
  });
  document.getElementById('e8d-why-add')?.addEventListener('click', () => {
    /* Button is hidden at five entries; guard kept as belt-and-braces. */
    if (state.d4.whys.length >= 5) return;
    state.d4.whys.push('');
    renderWhys();
    const box = document.getElementById('e8d-whys');
    box.querySelector('.e8d-whyrow:last-of-type input').focus();
  });

  function focusLastRowInput(boxId) {
    const box = document.getElementById(boxId);
    const last = box && box.lastElementChild;
    if (last) { const input = last.querySelector('input'); if (input) input.focus(); }
  }

  /* ── D2 impact calculator ── */
  function updateCalc() {
    const material = (parseFloat(state.d2.units) || 0) * (parseFloat(state.d2.unitCost) || 0);
    const effort   = (parseFloat(state.d2.hours) || 0) * (parseFloat(state.d2.hourlyRate) || 0);
    const total    = material + effort;
    const set = (id, v) => { const node = document.getElementById(id); if (node) node.textContent = v; };
    set('e8d-calc-material', fmtUSD(material));
    set('e8d-calc-effort',   fmtUSD(effort));
    set('e8d-calc-total',    fmtUSD(total));
  }

  /* ── validation ── */
  const filled = v => String(v == null ? '' : v).trim().length > 0;

  function stepRequireds(i) {
    switch (i) {
      case 0: return [
        { ok: filled(state.d0.title),   inputId: 'e8d-title',   msg: 'Problem title is required.' },
        { ok: filled(state.d0.owner),   inputId: 'e8d-owner',   msg: 'Report owner is required.' },
        { ok: filled(state.d0.trigger), inputId: 'e8d-trigger', msg: 'Choose the trigger for this 8D.' }
      ];
      case 1: return [
        { ok: filled(state.d1.champion), inputId: 'e8d-champion', msg: 'Name the team champion.' },
        { ok: state.d1.members.some(m => filled(m.name)), listErrorId: 'e8d-team-error', msg: 'Add at least one team member.' }
      ];
      case 2: return [
        { ok: state.d2.units !== '' && !isNaN(parseFloat(state.d2.units)), inputId: 'e8d-units', msg: 'Enter the number of units affected.' }
      ];
      case 3: return [
        { ok: state.d3.actions.some(a => filled(a.action)), listErrorId: 'e8d-contain-error', msg: 'Record at least one containment action.' }
      ];
      case 4: return [
        { ok: filled(state.d4.rootCause),   inputId: 'e8d-rootcause', msg: 'State the confirmed root cause.' },
        { ok: filled(state.d4.escapePoint), inputId: 'e8d-escape',    msg: 'Name the escape point.' },
        { ok: state.d4.whys.filter(filled).length >= 3, msg: 'Answer at least three steps of the 5-Why chain.' }
      ];
      case 5: return [
        { ok: state.d5.actions.some(a => filled(a.action)), listErrorId: 'e8d-ca-error', msg: 'Add at least one corrective action.' }
      ];
      case 6: return [
        { ok: filled(state.d6.method), inputId: 'e8d-verify-method', msg: 'Describe the verification method.' },
        { ok: filled(state.d6.result),  inputId: 'e8d-verify-result', msg: 'Record the observed result.' },
        { ok: !!state.d6.verified,     inputId: 'e8d-verified',      msg: 'Confirm effectiveness before leaving D6.' }
      ];
      case 7: return [
        { ok: state.d7.updates.some(u => filled(u.item)), listErrorId: 'e8d-prev-error', msg: 'Log at least one system update.' }
      ];
      case 8: return [
        { ok: filled(state.d8.lessons), inputId: 'e8d-lessons', msg: 'Capture lessons learned.' },
        { ok: filled(state.d8.signoff), inputId: 'e8d-signoff', msg: 'Name who signs the report off.' }
      ];
      default: return [];
    }
  }

  function showStepErrors(i, show) {
    stepRequireds(i).forEach(req => {
      if (req.inputId) {
        const input = document.getElementById(req.inputId);
        if (input) input.classList.toggle('invalid', !!show && !req.ok);
        const err = document.querySelector('[data-error-for="' + req.inputId + '"]');
        if (err) err.hidden = !(show && !req.ok);
      }
      if (req.listErrorId) {
        const err = document.getElementById(req.listErrorId);
        if (err) err.hidden = !(show && !req.ok);
      }
    });
  }

  const stepValid    = i => stepRequireds(i).every(r => r.ok);
  const stepComplete = stepValid;
  const stepFraction = i => {
    const reqs = stepRequireds(i);
    if (!reqs.length) return 1;
    return reqs.filter(r => r.ok).length / reqs.length;
  };

  /* ── progress + stepper + active panel ── */
  let activeStep = 0;

  function renderStepper() {
    const wrap = document.getElementById('e8dStepper');
    if (!wrap) return;
    wrap.innerHTML = '';
    STEP_LABELS.forEach((label, i) => {
      const chip = el('button', 'e8d-step-chip' + (i === activeStep ? ' is-active' : '') + (stepComplete(i) ? ' is-complete' : ''));
      chip.type = 'button';
      chip.setAttribute('role', 'tab');
      chip.setAttribute('aria-selected', i === activeStep ? 'true' : 'false');
      chip.appendChild(el('span', 'chip-dot'));
      chip.appendChild(el('span', null, 'D' + i + ' · ' + label));
      chip.addEventListener('click', () => {
        activateStep(i);
        smoothScrollTo(document.getElementById('e8d-step-' + i));
      });
      wrap.appendChild(chip);
    });
  }

  function activateStep(i) {
    activeStep = i;
    document.querySelectorAll('.e8d-step').forEach(panel => {
      const idx = parseInt(panel.dataset.step, 10);
      panel.classList.toggle('is-active', idx === i);
      panel.classList.toggle('is-complete', stepComplete(idx));
    });
    renderStepper();
  }

  function refresh() {
    /* progress = average of per-discipline completion fractions */
    let sum = 0;
    for (let i = 0; i < 9; i++) sum += stepFraction(i);
    const pct = Math.round((sum / 9) * 100);
    const fill = document.getElementById('e8dProgressFill');
    const text = document.getElementById('e8dProgressText');
    const bar  = document.getElementById('e8dProgress');
    if (fill) fill.style.width = pct + '%';
    if (text) text.textContent = pct + '%';
    if (bar)  bar.setAttribute('aria-valuenow', String(pct));
    document.querySelectorAll('.e8d-step').forEach(panel => {
      const idx = parseInt(panel.dataset.step, 10);
      panel.classList.toggle('is-complete', stepComplete(idx));
      panel.classList.toggle('is-active', idx === activeStep);
    });
    renderStepper();
  }

  /* prev / next */
  const statusLine = document.getElementById('e8dNavStatus');
  function setStatus(msg, cls) {
    if (!statusLine) return;
    statusLine.textContent = msg || '';
    statusLine.className = 'e8d-nav__status' + (cls ? ' ' + cls : '');
  }

  document.getElementById('e8dPrev')?.addEventListener('click', () => {
    if (activeStep > 0) {
      showStepErrors(activeStep, false);
      activateStep(activeStep - 1);
      setStatus('Reviewing D' + (activeStep) + ' — ' + STEP_LABELS[activeStep] + '.');
      smoothScrollTo(document.getElementById('e8d-step-' + activeStep));
    }
  });

  document.getElementById('e8dNext')?.addEventListener('click', () => {
    if (!stepValid(activeStep)) {
      showStepErrors(activeStep, true);
      setStatus('D' + activeStep + ' needs required entries before you continue.', 'err');
      toast('Complete the required fields in D' + activeStep + ' to continue.', true);
      return;
    }
    showStepErrors(activeStep, false);
    if (activeStep < 8) {
      activateStep(activeStep + 1);
      setStatus('D' + activeStep + ' complete — moved to D' + activeStep + ', ' + STEP_LABELS[activeStep] + '.', 'ok');
      smoothScrollTo(document.getElementById('e8d-step-' + activeStep));
    } else {
      setStatus('All disciplines captured — generate your report preview below.', 'ok');
      smoothScrollTo(document.getElementById('e8d-report-section'));
    }
  });

  /* ══════════════════════════════════════════════════════════
     SHARED PDF GENERATION — one path for both buttons.
     Rebuilds the styled report preview from the complete D0–D8
     state (buildPaper) and drives the same browser print pipeline
     the preview's "Print / save as PDF" button already uses, so
     Export PDF yields the identical document — colours, type,
     tables and the repeated logo included. No second template.
  ══════════════════════════════════════════════════════════ */
  function produceReportPdf(fromExport) {
    buildPaper();
    const paper    = document.getElementById('e8d-report-paper');
    const empty     = document.getElementById('e8d-report-empty');
    const printBtn  = document.getElementById('e8dBtnPrint');
    if (empty)    empty.hidden      = true;
    if (paper)    paper.hidden      = false;
    if (printBtn) printBtn.disabled = false;
    smoothScrollTo(document.getElementById('e8d-report-section'));
    if (fromExport) toast('Report generated — choose "Save as PDF" in the print dialog to download it.');
    window.print();
  }

  /* ── toolbar actions ── */
  document.getElementById('e8dBtnSave')?.addEventListener('click', () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      toast('Report saved in this browser.');
    } catch (err) {
      toast('Could not save — browser storage unavailable.', true);
    }
  });

  document.getElementById('e8dBtnClear')?.addEventListener('click', () => {
    if (!confirm('Clear every field in this 8D report and start over? This cannot be undone.')) return;
    state = blankState();
    try { localStorage.removeItem(STORAGE_KEY); } catch (err) { /* storage optional */ }
    hydrateStaticInputs();
    rerenderLists();
    updateCalc();
    refresh();
    setStatus('Report cleared.');
    toast('Report cleared.');
    const paper = document.getElementById('e8d-report-paper');
    const empty = document.getElementById('e8d-report-empty');
    const printBtn = document.getElementById('e8dBtnPrint');
    if (paper) paper.hidden = true;
    if (empty) empty.hidden = false;
    if (printBtn) printBtn.disabled = true;
  });

  document.getElementById('e8dBtnExport')?.addEventListener('click', () => {
    produceReportPdf(true);
  });

  const importInput = document.getElementById('e8dImportFile');
  document.getElementById('e8dBtnImport')?.addEventListener('click', () => importInput && importInput.click());
  importInput?.addEventListener('change', () => {
    const file = importInput.files && importInput.files[0];
    importInput.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onerror = () => toast('Could not read that file.', true);
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const report = parsed && parsed.report ? parsed.report : parsed;
        if (!report || !report.d0 || !report.d4 || !report.d8) throw new Error('shape');
        state = blankState();
        Object.keys(state).forEach(sec => {
          if (report[sec] && typeof report[sec] === 'object') Object.assign(state[sec], report[sec]);
        });
        /* ensure list shapes */
        state.d1.members = Array.isArray(state.d1.members) && state.d1.members.length ? state.d1.members : [{ name: '', role: '', dept: '' }];
        state.d3.actions  = Array.isArray(state.d3.actions)  && state.d3.actions.length  ? state.d3.actions  : [{ action: '', owner: '', date: '', status: 'Planned' }];
        state.d5.actions  = Array.isArray(state.d5.actions)  && state.d5.actions.length  ? state.d5.actions  : [{ action: '', owner: '', due: '', status: 'Planned' }];
        state.d7.updates  = Array.isArray(state.d7.updates)  && state.d7.updates.length  ? state.d7.updates  : [{ item: '', owner: '' }];
        state.d4.whys     = Array.isArray(state.d4.whys) && state.d4.whys.length
          ? state.d4.whys.filter(w => typeof w === 'string' || typeof w === 'number').slice(0, 5).map(w => String(w || ''))
          : [''];
        hydrateStaticInputs();
        rerenderLists();
        updateCalc();
        refresh();
        persist(true);
        toast('Report data imported and restored.');
      } catch (err) {
        toast('That file is not a valid 8D report export.', true);
      }
    };
    reader.readAsText(file);
  });

  /* ── report preview ── */
  const STATUS_DONE = ['Verified', 'In effect'];

  function paperKV(label, value) {
    const p = el('p', 'e8d-paper__kv');
    const b = el('b', null, label + ': ');
    p.appendChild(b);
    p.appendChild(document.createTextNode(value || '—'));
    return p;
  }

  function paperSec(num, title, bodyNodes) {
    const sec = el('section', 'e8d-paper__sec');
    const head = el('h3', 'e8d-paper__sec-title');
    head.appendChild(el('span', 'e8d-paper__sec-num', 'D' + num));
    head.appendChild(document.createTextNode(title));
    sec.appendChild(head);
    bodyNodes.forEach(n => sec.appendChild(n));
    return sec;
  }

  function listTable(rows, cols) {
    const table = el('table', 'e8d-paper__table');
    const thead = el('thead'); const trh = el('tr');
    cols.forEach(c => trh.appendChild(el('th', null, c.label)));
    thead.appendChild(trh); table.appendChild(thead);
    const tbody = el('tbody');
    rows.forEach(row => {
      const tr = el('tr');
      cols.forEach(c => {
        if (c.status) {
          const td = el('td');
          const span = el('span', 'e8d-paper__status' + (STATUS_DONE.indexOf(row[c.key]) > -1 ? ' e8d-paper__status--done' : ''), row[c.key] || '—');
          td.appendChild(span);
          tr.appendChild(td);
        } else {
          tr.appendChild(el('td', null, row[c.key] || '—'));
        }
      });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    return table;
  }

  function buildPaper() {
    const paper = document.getElementById('e8d-report-paper');
    paper.innerHTML = '';

    const head = el('div', 'e8d-paper__head');
    head.appendChild(el('p', 'e8d-paper__kicker', '8D Problem-Solving Report'));
    head.appendChild(el('h2', 'e8d-paper__title', state.d0.title || 'Untitled 8D report'));
    const meta = el('div', 'e8d-paper__meta');
    [
      ['Report owner', state.d0.owner],
      ['Trigger', state.d0.trigger],
      ['Severity', state.d0.severity],
      ['Target closure', state.d0.target || '—'],
      ['Opened', state.d0.opened || '—'],
      ['Team lead', state.d1.lead || state.d1.champion],
      ['Verified', state.d6.verified ? 'Yes — containment can be withdrawn' : 'Not yet'],
      ['Closed', state.d8.closed || '—']
    ].forEach(pair => {
      const item = el('div', 'e8d-paper__meta-item');
      item.appendChild(el('span', null, pair[0]));
      item.appendChild(el('strong', null, pair[1] || '—'));
      meta.appendChild(item);
    });
    head.appendChild(meta);
    paper.appendChild(head);

    /* D0 */
    const d0body = [];
    if (filled(state.d0.symptom)) d0body.push(el('p', null, state.d0.symptom));
    paper.appendChild(paperSec(0, 'Prepare the response', d0body.length ? d0body : [el('p', null, '(No symptom description captured.)')]));

    /* D1 */
    const d1body = [
      paperKV('Champion', state.d1.champion),
      paperKV('Team lead', state.d1.lead),
      listTable(state.d1.members.map(m => ({ name: m.name || '—', role: m.role || '—', dept: m.dept || '—' })),
        [{ label: 'Member', key: 'name' }, { label: 'Role', key: 'role' }, { label: 'Function', key: 'dept' }])
    ];
    paper.appendChild(paperSec(1, 'Establish the team', d1body));

    /* D2 */
    const material = (parseFloat(state.d2.units) || 0) * (parseFloat(state.d2.unitCost) || 0);
    const effort   = (parseFloat(state.d2.hours) || 0) * (parseFloat(state.d2.hourlyRate) || 0);
    const d2body = [];
    if (filled(state.d2.isText)) d2body.push(paperKV('Problem IS', state.d2.isText));
    if (filled(state.d2.isNotText)) d2body.push(paperKV('Problem IS NOT', state.d2.isNotText));
    d2body.push(paperKV('Units affected', state.d2.units !== '' ? String(state.d2.units) + (state.d2.escaped ? ' (escaped to customer)' : '') : '—'));
    if (state.d2.rate !== '') d2body.push(paperKV('Defect rate observed', state.d2.rate + '%'));
    d2body.push(paperKV('Scrap / rework exposure', fmtUSD(material)));
    d2body.push(paperKV('Investigation effort', fmtUSD(effort)));
    d2body.push(paperKV('Quantified impact', fmtUSD(material + effort)));
    paper.appendChild(paperSec(2, 'Describe and quantify the problem', d2body));

    /* D3 */
    paper.appendChild(paperSec(3, 'Contain the symptom', [
      filled(state.d3.strategy) ? el('p', null, state.d3.strategy) : el('p', null, '(No containment strategy summary captured.)'),
      listTable(state.d3.actions, [
        { label: 'Containment action', key: 'action' },
        { label: 'Owner', key: 'owner' },
        { label: 'Date', key: 'date' },
        { label: 'Status', key: 'status', status: true }
      ])
    ]));

    /* D4 */
    const d4body = [];
    const whys = state.d4.whys.filter(filled);
    if (whys.length) {
      whys.forEach((w, i) => d4body.push(paperKV('Why ' + (i + 1), w)));
    } else {
      d4body.push(el('p', null, '(No 5-Why answers captured.)'));
    }
    d4body.push(paperKV('Confirmed root cause', state.d4.rootCause));
    d4body.push(paperKV('Escape point', state.d4.escapePoint));
    d4body.push(paperKV('Evidence', state.d4.evidence));
    paper.appendChild(paperSec(4, 'Find the root cause', d4body));

    /* D5 */
    paper.appendChild(paperSec(5, 'Choose permanent corrective actions', [
      filled(state.d5.selectionNote) ? el('p', null, state.d5.selectionNote) : el('p', null, ''),
      listTable(state.d5.actions, [
        { label: 'Corrective action', key: 'action' },
        { label: 'Owner', key: 'owner' },
        { label: 'Due', key: 'due' },
        { label: 'Status', key: 'status', status: true }
      ])
    ].filter(Boolean)));

    /* D6 */
    paper.appendChild(paperSec(6, 'Implement and verify', [
      paperKV('Implemented on', state.d6.implemented),
      paperKV('Verification method', state.d6.method),
      paperKV('Result observed', state.d6.result),
      paperKV('Containment withdrawn on', state.d6.withdrawn),
      paperKV('Effectiveness verified', state.d6.verified ? 'Yes' : 'Not yet')
    ]));

    /* D7 */
    paper.appendChild(paperSec(7, 'Prevent recurrence', [
      listTable(state.d7.updates, [
        { label: 'System / document updated', key: 'item' },
        { label: 'Owner', key: 'owner' }
      ]),
      paperKV('Read-across', state.d7.readAcross)
    ]));

    /* D8 */
    paper.appendChild(paperSec(8, 'Close and recognise', [
      paperKV('Lessons learned', state.d8.lessons),
      paperKV('Team recognition', state.d8.recognition),
      paperKV('Signed off by', state.d8.signoff),
      paperKV('Closed on', state.d8.closed)
    ]));

    /* open-items flag list — genuine completeness check */
    const open = [];
    for (let i = 0; i < 9; i++) {
      if (!stepValid(i)) open.push('D' + i);
    }
    const foot = el('div', 'e8d-paper__footer');
    if (open.length) {
      const flag = el('span', 'e8d-paper__flag', 'Open disciplines: ' + open.join(', ') + '. ');
      foot.appendChild(flag);
      foot.appendChild(document.createTextNode('This report is a working draft — the flagged disciplines still have required entries outstanding.'));
    } else {
      foot.appendChild(document.createTextNode('All nine disciplines complete. Generated ' + new Date().toLocaleDateString() + ' with the RethinkingWeb 8D report builder — www.rethinkingweb.com/8d'));
    }
    paper.appendChild(foot);
  }

  document.getElementById('e8dBtnPreview')?.addEventListener('click', () => {
    buildPaper();
    const paper = document.getElementById('e8d-report-paper');
    const empty = document.getElementById('e8d-report-empty');
    const printBtn = document.getElementById('e8dBtnPrint');
    if (empty) empty.hidden = true;
    if (paper) paper.hidden = false;
    if (printBtn) printBtn.disabled = false;
    const openCount = [];
    for (let i = 0; i < 9; i++) if (!stepValid(i)) openCount.push(i);
    toast(openCount.length
      ? 'Preview generated — ' + openCount.length + ' discipline(s) still have open items.'
      : 'Preview generated — all disciplines complete.');
  });

  document.getElementById('e8dBtnPrint')?.addEventListener('click', () => {
    produceReportPdf(false);
  });


  /* ══════════════════════════════
     8. INIT — restore, bind, render
  ══════════════════════════════ */
  let restored = false;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed && parsed.d0) {
        state = blankState();
        Object.keys(state).forEach(sec => {
          if (parsed[sec] && typeof parsed[sec] === 'object') Object.assign(state[sec], parsed[sec]);
        });
        restored = ['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8'].some(sec => {
          const vals = Object.values(parsed[sec] || {});
          return vals.some(v => (typeof v === 'string' && v.trim()) || (Array.isArray(v) && v.length));
        });
      }
    }
  } catch (err) { restored = false; }

  hydrateStaticInputs();
  bindStaticInputs();
  rerenderLists();
  updateCalc();
  activateStep(0);
  refresh();
  if (restored) toast('Restored your saved 8D report from this browser.');

});
