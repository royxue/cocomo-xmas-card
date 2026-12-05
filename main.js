/* COCOMO compact four-beat Christmas card — page-flip prototype.
   The card lies on a table. Cover (waits for a tap, then turns open onto the left) → 1 writing
   in the cabin → the cabin page turns → 2 short arrival on the chassis → 3 two knocks, door
   opens → the doorway page turns as COCOMO offers the envelope → 4 the last page, the same
   doorway: the envelope is offered (waits for a tap), the letter unfolds, COCOMO waves;
   Replay shuts the card.

   Two clocks, both advanced by one requestAnimationFrame loop:
     `story`   drives the acted poses through keyframe tracks; it holds at T.wait until the
               envelope is tapped, then runs on.
     `ambient` drives snow, flame frames, glow, breathing and idle blinks; it never holds.
   Neither advances while paused or while the tab is hidden, so both resume where they stopped.

   Dev query params:  ?t=<seconds>  freeze at a story time (past T.wait counts as opened)
                      ?cover=<0–1>  set how far the cover is open (1 skips it; ?t= implies 1)
                      ?blink=1      freeze with eyes closed (use with ?t=)
                      ?rm=1         behave as if prefers-reduced-motion were set
                      ?lang=en|ja
   Link param:        ?to=<code>    the recipient's name (see name-code.js, make-links.html)
                      ?arm=<deg>    hold the waving arm at an angle (use with ?t= past the tap) */
(() => {
  'use strict';

  const W = 1536;
  const H = 1024;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const params = new URLSearchParams(location.search);

  // ---------- language (strings copied verbatim from the original card) ----------
  const I18N = {
    en: {
      hintEnvelope: 'Tap the envelope!',
      cardTitle: 'Merry Christmas!',
      cardThanks: 'Thank you for <span class="nb">pre-ordering</span> COCOMO.',
      cardPromise: 'Next year, I’ll be coming home to you.',
      cardSign: '— COCOMO',
      cardTo: (name) => `Dear ${name},`,
      replay: 'Replay',
      // Prototype copy for the cover and the salutation; not from the original card.
      coverFrom: 'A Christmas card from COCOMO',
      coverHint: 'Tap to open',
      loading: 'Opening your card…',
      langSwitch: '日本語',
      music: 'Music',
      moilangNote: 'Moi Lang — COCOMO’s own language. kokomo! welcome home · rimi~ thanks · pomo! happy',
      moilangLink: 'About Moi Lang',
    },
    ja: {
      hintEnvelope: '封筒をタップ！',
      cardTitle: 'メリークリスマス！',
      cardThanks: 'COCOMOをご予約いただき、<br>ありがとうございます。',
      cardPromise: '来年、あなたのもとへ<br>会いにいきます。',
      cardSign: '— COCOMOより',
      cardTo: (name) => `${name} 様`,
      replay: 'もういちど',
      coverFrom: 'COCOMOからのクリスマスカード',
      coverHint: 'タップしてひらく',
      loading: 'カードを準備中…',
      langSwitch: 'English',
      music: '音楽',
      moilangNote: 'Moi Lang — COCOMO のことば。ここも！おかえり · りみ〜ありがとう · ぽも！うれしい',
      moilangLink: 'Moi Lang について',
    },
  };

  let lang = params.get('lang');
  if (!I18N[lang]) lang = (navigator.language || 'en').toLowerCase().startsWith('ja') ? 'ja' : 'en';

  // The recipient's name, from the link. No name (or a code that does not check out): the
  // letter simply has no salutation.
  const recipient = window.CardName ? window.CardName.decode(params.get('to')) : null;

  function applyLang() {
    const t = I18N[lang];
    document.documentElement.lang = lang;
    $$('[data-i18n]').forEach((el) => {
      const v = t[el.dataset.i18n];
      if (typeof v === 'string') el.innerHTML = v;
    });
    $$('.card-to').forEach((el) => {
      el.hidden = !recipient;
      el.classList.toggle('long', !!recipient && [...recipient].length > 18);
      el.parentElement.classList.toggle('has-to', !!recipient);
      el.textContent = recipient ? t.cardTo(recipient) : '';   // text, never markup
    });
    $$('[data-i18n-label]').forEach((el) => el.setAttribute('aria-label', t[el.dataset.i18nLabel]));
    $('#btn-lang').textContent = t.langSwitch;
    $('#btn-music').setAttribute('aria-label', t.music);
  }
  $('#btn-lang').addEventListener('click', () => {
    lang = lang === 'en' ? 'ja' : 'en';
    applyLang();
  });
  // The letter's lower half shows a copy of the same writing (see style.css, .letter-body).
  $('#letter-face').appendChild($('.letter-top .letter-body').cloneNode(true));
  applyLang();

  // ---------- audio: synthesized music-box Jingle Bells (copied from the original card),
  // plus the sound effects in sfx.js ----------
  const audio = (() => {
    let ctx, master, fx, timer, muted = false, windLevel = 0;
    const BEAT = 0.3;
    const F = { C: 523.25, D: 587.33, E: 659.25, F: 698.46, G: 783.99 };
    const MELODY = [
      'E1 E1 E2 E1 E1 E2 E1 G1 C1.5 D.5 E4',
      'F1 F1 F1.5 F.5 F1 E1 E1 E.5 E.5 E1 D1 D1 E1 D2 G2',
      'E1 E1 E2 E1 E1 E2 E1 G1 C1.5 D.5 E4',
      'F1 F1 F1.5 F.5 F1 E1 E1 E.5 E.5 G1 G1 F1 D1 C4',
    ].join(' ').split(' ').map((n) => [F[n[0]], parseFloat(n.slice(1))]);
    // bass root per bar (Hz)
    const BASS = [130.81, 130.81, 130.81, 130.81, 174.61, 130.81, 146.83, 196,
      130.81, 130.81, 130.81, 130.81, 174.61, 130.81, 196, 130.81];
    const TOTAL = 64 * BEAT;

    function tone(freq, t, vol, decay, type = 'sine') {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(master);
      o.start(t);
      o.stop(t + decay + 0.05);
    }

    function scheduleLoop(t0) {
      // While the context is suspended (pause, hidden tab) its clock stands still: wait.
      if (ctx.state !== 'running') {
        timer = setTimeout(() => scheduleLoop(t0), 400);
        return;
      }
      if (t0 < ctx.currentTime) t0 = ctx.currentTime + 0.1;
      let t = t0;
      for (const [f, beats] of MELODY) {
        tone(f, t, 0.22, 0.9);
        tone(f * 3, t, 0.035, 0.25); // music-box chime partial
        t += beats * BEAT;
      }
      BASS.forEach((f, bar) => {
        const bt = t0 + bar * 4 * BEAT;
        tone(f, bt, 0.12, 1.0, 'triangle');
        tone(f * 1.5, bt + 2 * BEAT, 0.07, 0.8, 'triangle');
      });
      timer = setTimeout(() => scheduleLoop(t0 + TOTAL), (t0 + TOTAL - ctx.currentTime - 0.25) * 1000);
    }

    return {
      start() {
        if (ctx) return;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = muted ? 0 : 0.7;
        master.connect(ctx.destination);
        if (window.CardSfx) fx = window.CardSfx(ctx, master);
        scheduleLoop(ctx.currentTime + 0.15);
      },
      setRunning(on) {
        if (!ctx) return;
        if (on) ctx.resume(); else ctx.suspend();
      },
      toggle() {
        muted = !muted;
        if (master) master.gain.setTargetAtTime(muted ? 0 : 0.7, ctx.currentTime, 0.05);
        return !muted;
      },
      // One sound effect from sfx.js, now. Silent until the context is running.
      play(name, ...args) {
        if (!fx || ctx.state !== 'running') return;
        fx[name](ctx.currentTime, ...args);
      },
      // The wind outside, 0–1. Called every frame; only a real change reaches the context.
      wind(level) {
        if (!fx || ctx.state !== 'running' || Math.abs(level - windLevel) < 0.02) return;
        windLevel = level;
        fx.wind(ctx.currentTime, level);
      },
      // Official Moi Lang word, played once when the greeting card opens.
      // Uses a separate HTMLAudio element so the looping music-box is not restarted.
      speakMoi(name) {
        try {
          const a = new Audio(`assets-lookdev/audio/moilang/${name}.mp3?v=a2`);
          a.volume = 0.9;
          const play = () => { a.play().catch(() => {}); };
          if (ctx && ctx.state === 'suspended') ctx.resume().then(play, play);
          else play();
        } catch (err) { /* optional; never block the card */ }
      },
    };
  })();

  // ---------- keyframe tracks ----------
  // Pose-to-pose: a track is a list of [time, value, ease]. The value holds until the next
  // key's segment begins; `ease` shapes the arrival at that key. No overshoot, no springs.
  const linear = (u) => u;
  const easeIn = (u) => u * u;
  const easeOut = (u) => 1 - (1 - u) ** 3;
  const easeInOut = (u) => (u < 0.5 ? 4 * u ** 3 : 1 - ((-2 * u + 2) ** 3) / 2);

  function track(keys) {
    for (let i = 1; i < keys.length; i++) {
      if (keys[i][0] < keys[i - 1][0]) throw new Error(`track keys out of order at ${keys[i][0]}`);
    }
    return (t) => {
      if (t <= keys[0][0]) return keys[0][1];
      for (let i = 1; i < keys.length; i++) {
        if (t < keys[i][0]) {
          const [t0, v0] = keys[i - 1];
          const [t1, v1, ease = easeInOut] = keys[i];
          return t1 === t0 ? v1 : v0 + (v1 - v0) * ease((t - t0) / (t1 - t0));
        }
      }
      return keys[keys.length - 1][1];
    };
  }
  const hold = (keys, t) => keys.push([t, keys[keys.length - 1][1]]);

  // ---------- story timeline (seconds) ----------
  const T = {
    // t115u: writing is about half as long — two short phrases, a couple of
    // visible pencil strokes each, then the letter is checked and we leave.
    phrases: [{ at: 0.9, base: 0 }, { at: 3.2, base: -1.5 }],
    finish: 5.05,     // pencil lifts, COCOMO looks the letter over
    veilOut: 6.1,     // the cabin page starts to turn
    cut: 6.5,         // cabin → doorway (the turn ends 0.7 s later)
    ride: 6.6,        // chassis glides in
    dismount: 10.7,
    knock1: 12.3,     // anticipation starts; contact 0.42 s later
    knock2: 13.08,
    door: 14.75,
    offer: 16.25,
    hint: 17.25,
    wait: 17.7,       // story holds here until the envelope is tapped
  };
  const STRIKE1 = T.knock1 + 0.42;
  const STRIKE2 = T.knock2 + 0.36;
  const STRIKE_HOLD = 0.16;
  const MARKS_HOLD = 0.13;

  // Beat 1 — the pencil arm only rotates about its root (688,573) plus a few px of slide,
  // so the hand stays attached. Positive rotation lifts the tip.
  const PENCIL_ROOT = [688, 573];
  const PENCIL_TIP = [503, 652];
  // t138u: official Moilang glyphs in official #5ec8ee, one horizontal row
  // (kokomo, rimi, pomo), written more slowly across the locked beat-1 window.
  // Paths are the repo copies of official MoiGlyph SVGs
  // (data-source https://ludensai.com/assets/MoiGlyph-nzsSoAJg.js,
  // also used at https://ludensai.com/moilang/ and in
  // assets-lookdev/moilang/{kokomo,rimi,pomo}.svg). No invented marks.
  const LIFT = 3.4;
  const vx = PENCIL_TIP[0] - PENCIL_ROOT[0];
  const vy = PENCIL_TIP[1] - PENCIL_ROOT[1];
  const MOI_INK_COLOR = '#5ec8ee';
  const MOI_PARTS = [{"word":"kokomo","kind":"body","d":"M123.33,130.65c-1.94,1.33-4.05,2.34-6.33,2.62-6.76.82-11.76.1-17.26-4.06-1.66-1.26-3.32-2.5-4.6-4.12l-2.13-2.71c-1.47-1.87-2.27-4.08-3.04-6.33l-2.04-6c-1.37-4.05-2.02-9.56.19-13.14l2.1-3.4,1.96-2.64,2.51-3.23,2-2.41c3.43-4.15,8.05-7.38,13.41-8.48l2.69-.55c1.76-.36,3.61-.28,5.42-.13,2.61.2,5.1.72,7.22,2.17,1.01.69,1.94,1.39,2.74,2.3l2.58,2.94,2.27,2.99,3.17,4.64,2.76,3.9c2.88,4.07,1.52,9.68.32,14.33-.32,1.23-.33,2.74-.92,3.84l-2.16,4.07-1.95,3.59c-1.3,2.39-4.89,5.66-7.29,7.31l-3.63,2.49Z","tx":-66.88,"ty":-0.57,"s":0.1304,"x0":460,"y0":642,"vbY":44.0,"bbox":[462.58,646.09,469.62,653.61],"draw":[[463.64,650.6],[466.1,648.72],[468.92,649.85]],"from":1.32,"to":1.54},{"word":"kokomo","kind":"mark","d":"M73.64,89.76c-3.84-.71-6.77-5.26-6.78-8.91-.02-6.02,2.18-9.53,6.36-13.46.3-.28.63-.54.98-.76l13.61-8.56c2.63-1.66,6.11-1.36,8.68.23,2.38,1.48,3.5,4.33,2.89,7.07-.56,2.53-2.07,5.13-3.76,7.29l-8.99,11.49c-2.86,3.66-7.73,6.58-12.99,5.61Z","tx":-66.88,"ty":-0.57,"s":0.1304,"x0":460,"y0":642,"vbY":44.0,"bbox":[460.0,643.62,464.26,647.92],"draw":[[460.0,645.77],[462.13,646.63],[464.26,645.77]],"from":1.59,"to":1.71},{"word":"kokomo","kind":"body","d":"M123.33,130.65c-1.94,1.33-4.05,2.34-6.33,2.62-6.76.82-11.76.1-17.26-4.06-1.66-1.26-3.32-2.5-4.6-4.12l-2.13-2.71c-1.47-1.87-2.27-4.08-3.04-6.33l-2.04-6c-1.37-4.05-2.02-9.56.19-13.14l2.1-3.4,1.96-2.64,2.51-3.23,2-2.41c3.43-4.15,8.05-7.38,13.41-8.48l2.69-.55c1.76-.36,3.61-.28,5.42-.13,2.61.2,5.1.72,7.22,2.17,1.01.69,1.94,1.39,2.74,2.3l2.58,2.94,2.27,2.99,3.17,4.64,2.76,3.9c2.88,4.07,1.52,9.68.32,14.33-.32,1.23-.33,2.74-.92,3.84l-2.16,4.07-1.95,3.59c-1.3,2.39-4.89,5.66-7.29,7.31l-3.63,2.49Z","tx":10.92,"ty":-0.57,"s":0.1304,"x0":460,"y0":642,"vbY":44.0,"bbox":[472.73,646.09,479.77,653.61],"draw":[[473.79,650.6],[476.25,648.72],[479.06,649.85]],"from":1.76,"to":1.98},{"word":"kokomo","kind":"mark","d":"M73.64,89.76c-3.84-.71-6.77-5.26-6.78-8.91-.02-6.02,2.18-9.53,6.36-13.46.3-.28.63-.54.98-.76l13.61-8.56c2.63-1.66,6.11-1.36,8.68.23,2.38,1.48,3.5,4.33,2.89,7.07-.56,2.53-2.07,5.13-3.76,7.29l-8.99,11.49c-2.86,3.66-7.73,6.58-12.99,5.61Z","tx":10.92,"ty":-0.57,"s":0.1304,"x0":460,"y0":642,"vbY":44.0,"bbox":[470.15,643.62,474.41,647.92],"draw":[[470.15,645.77],[472.28,646.63],[474.41,645.77]],"from":2.03,"to":2.15},{"word":"kokomo","kind":"body","d":"M265.49,131.8l-3.23.85c-5.06,1.33-9.72,1.14-14.63-.65-1.43-.52-2.94-.94-4.2-1.76l-3.32-2.17c-1.96-1.28-3.23-3.36-4.72-5.14-1.04-1.24-1.94-2.48-2.46-4.02-2.31-4.03-3.26-8.47-3.26-13.12,0-3.63.97-6.83,2.9-9.83l2.34-3.63,2.49-3.27,2.45-3.01,3.2-3.58c.9-1,2.12-1.91,3.26-2.69,2.41-1.65,6.15-2.72,9.15-3.22,2.17-.36,4.25.27,6.15,1.12l3.45,1.29,2.73,1.4,2.85,1.84,3.42,2.83,3.34,3.46c1.28,1.32,2.19,2.8,3.17,4.37l2.29,3.67c1.26,2.02,1.89,4.22,1.82,6.66-.13,4.79-.79,9.4-2.37,13.92-.59,1.7-3.57,6.03-5.08,7.4l-3.14,2.83-2.79,1.9-2.82,1.6-2.97.98Z","tx":-64.07,"ty":-0.5,"s":0.1304,"x0":460,"y0":642,"vbY":44.0,"bbox":[481.6,646.17,488.78,653.61],"draw":[[482.68,650.63],[485.19,648.77],[488.06,649.89]],"from":2.2,"to":2.42},{"word":"kokomo","kind":"mark","d":"M254.56,56.79c.14-.07.29-.1.44-.07l6.38,1.15.14.02.14.02h0c1.29.14,2.06,1.5,1.53,2.68l-.82,1.81-.02.05-.02.05h0c-.18.43-.58.72-1.04.79l-8.67,1.52c-.12.02-.25,0-.35-.08h0c-.19-.13-.27-.38-.18-.6.39-1.01.78-2.06,1.14-3.19.02-.05.03-.11.05-.17l.81-3.43c.05-.22.2-.41.4-.51l.09-.05ZM253.04,49.21c-2.34,0-4.42,1.55-5.13,3.81l-1.77,5.6c-.85,2.7-2.02,5.17-2.86,7.77-.95,2.94,1.24,5.95,4.32,5.95.01,0,.03,0,.04,0,.12,0,.23,0,.35-.02l4.94-.42,9.95-1.3c2.68-.35,4.97-2.08,6.05-4.56l.25-.57,2.86-6.34h0c1.51-3.55-.79-7.55-4.62-8.06-.45-.06-.91-.11-1.38-.17l-3.55-.39-7.52-1.12c-.54-.08-1.08-.13-1.63-.17-.1,0-.2,0-.3,0h0Z","tx":-64.07,"ty":-0.5,"s":0.1304,"x0":460,"y0":642,"vbY":44.0,"bbox":[483.35,642.61,487.19,645.63],"draw":[[483.35,644.12],[485.27,644.73],[487.19,644.12]],"from":2.47,"to":2.59},{"word":"kokomo","kind":"tail","d":"M307.53,133.69l-4.56.08s-.1,0-.14,0l-3.17-.21c-1.64-.11-2.72-1.77-2.15-3.31l.58-1.56c.05-.12.08-.25.11-.38l.95-4.84s.02-.07.03-.11c1.11-4.06,1.84-8.02,2.35-12.23s2.13-8.05,3.4-12.09l2.52-8.06,2.84-9.88c.21-1.16.66-2.51,1.79-2.58l5.14-.48,2.32-.13c1.25-.07,2.17,1.17,1.71,2.33-.42,1.07-.64,2.16-.74,3.46l-.56,7.48c-.15,1.99-.6,3.95-1.39,5.78-2.05,4.79-2.62,9.72-2.89,14.78-.13,2.41-.78,4.57-1.41,6.86l-2.33,8.46s-.02.06-.02.1l-1.1,5.15c-.17.8-.88,1.37-1.7,1.37h-1.58Z","tx":-62.77,"ty":0.0,"s":0.1304,"x0":460,"y0":642,"vbY":44.0,"bbox":[490.6,646.42,493.73,653.71],"draw":[[492.16,646.42],[492.16,650.07],[492.16,653.71]],"from":2.64,"to":2.78},{"word":"kokomo","kind":"tail","d":"M328.22,113.39c-.12.51-.58.85-1.1.85-2.74-.01-4.3.81-7.05.81-.85,0-1.48-.86-1.24-1.61l1.18-5.58c.47-2.4.31-4.56,1.21-6.83l1-2.52c.14-.35.44-.61.81-.68l2.55-.54c1.71-.36,3.32-.71,4.98-.7,1.3,0,2.37,1.05,2.42,2.35.03.87-.02,1.71-.31,2.3l-1.95,4.11c-1.1,2.31-2.01,4.72-2.31,7.23,0,.04-.01.07-.02.11l-.17.7Z","tx":-62.77,"ty":0.0,"s":0.1304,"x0":460,"y0":642,"vbY":44.0,"bbox":[493.39,648.86,495.25,651.27],"draw":[[494.32,648.86],[494.32,650.06],[494.32,651.27]],"from":2.83,"to":2.97},{"word":"rimi","kind":"body","d":"M136.97,129.23c-3.24,1.07-6.34,1.13-9.52.19-.73-.22-1.81-.48-2.36-.85l-1.95-1.29c-3.22-2.13-4.74-7.47-4.2-11.76l.87-7,.57-4.48c.54-4.24,4.09-10.15,7.19-13.61l3.33-3.71,3.58-3.75,2.88-3.58,3.11-3.37c2.14-2.31,4.56-4.34,7.74-4.83,3.53-.54,7.45.04,10.56,1.69,1.38.73,2.93,1.59,3.88,2.85,2.85,3.79,4.71,8.09,3.48,12.74l-1.48,5.6c-1.58,5.99-.71,10.51-2.37,15.04-.96,2.63-2.61,4.8-4.14,7.09-1.29,1.93-2.79,3.32-4.68,4.63l-5.63,3.91-5.45,2.7-5.37,1.78Z","tx":-104.13,"ty":2.92,"s":0.1304,"x0":497.2435,"y0":642,"vbY":44.0,"bbox":[499.16,645.9,505.38,653.61],"draw":[[500.09,650.53],[502.27,648.6],[504.76,649.76]],"from":3.32,"to":3.48},{"word":"rimi","kind":"mark","d":"M129.12,71.41c-2.11,5.12-5.61,10.91-10.77,10.79-7.92-.19-14.62-5.43-14.19-13.58.19-3.59.37-7.87,2.3-10.85,2.81-4.33,8.09-5.09,12.68-4.85,5.57.29,10.25,1.7,11.2,7.37.64,3.85.27,7.51-1.22,11.11Z","tx":-104.13,"ty":2.92,"s":0.1304,"x0":497.2435,"y0":642,"vbY":44.0,"bbox":[497.25,643.54,500.7,647.36],"draw":[[497.25,645.45],[498.97,646.22],[500.7,645.45]],"from":3.505,"to":3.595},{"word":"rimi","kind":"body","d":"M132.53,133.14c-1.44.91-6.05.53-8.78-.04-1.55-.33-2.9-1.31-4.23-2.16-3.78-2.41-3.86-4.82-3.98-9.22l-.05-1.99c-.03-1.06.04-2.13.2-3.18l.88-5.69c.54-3.52,2.09-7.56,3.98-10.73.24-.41.47-.82.69-1.24.9-1.66,2.07-3.05,3.11-4.65l3-4.59,1.24-1.79c.32-.47.67-.92,1.04-1.36l2.15-2.54c2.39-2.82,5.62-5.57,8.98-7.04,1.21-.53,2.55-1.23,3.86-1.38,4.4-.5,7.32-.19,9.51,3.59l1.87,3.24c.72,1.25,1.16,2.81,1.67,4.21,1.35,3.73,1.25,8.69.02,12.34l-2.97,8.82c-.64,1.89-.66,4.14-1.82,5.79l-4.06,5.75c-.97,1.37-1.86,2.66-3.18,3.64-.3.22-.6.44-.87.69l-4.39,3.96c-.45.41-.92.79-1.41,1.14l-2.99,2.19c-.32.24-.65.46-.99.67l-2.47,1.56Z","tx":-39.08,"ty":-0.68,"s":0.1304,"x0":497.2435,"y0":642,"vbY":44.0,"bbox":[507.21,646.0,512.84,653.61],"draw":[[508.05,650.57],[510.02,648.66],[512.28,649.8]],"from":3.62,"to":3.78},{"word":"rimi","kind":"mark","d":"M143.72,56.85c.14-.07.29-.1.44-.07l6.37,1.15.14.02.14.02h0c1.28.14,2.06,1.5,1.52,2.67l-.81,1.8-.02.05-.02.05h0c-.18.43-.58.72-1.04.78l-8.65,1.52c-.12.02-.25,0-.35-.08h0c-.19-.13-.27-.38-.18-.59.39-1.01.78-2.06,1.13-3.18.02-.05.03-.11.05-.17l.81-3.42c.05-.22.2-.41.4-.51l.09-.05ZM142.21,49.28c-2.34,0-4.41,1.55-5.13,3.8l-1.77,5.59c-.85,2.7-2.01,5.16-2.85,7.76-.95,2.93,1.24,5.94,4.31,5.94.01,0,.03,0,.04,0,.12,0,.23,0,.35-.02l4.93-.42,9.93-1.3c2.67-.35,4.96-2.08,6.03-4.55l.25-.57,2.86-6.33h0c1.51-3.55-.79-7.54-4.61-8.05-.45-.06-.9-.11-1.38-.17l-3.55-.39-7.51-1.12c-.54-.08-1.08-.13-1.62-.17-.1,0-.2,0-.3,0h0Z","tx":-39.08,"ty":-0.68,"s":0.1304,"x0":497.2435,"y0":642,"vbY":44.0,"bbox":[509.4,642.6,513.23,645.61],"draw":[[509.4,644.11],[511.31,644.71],[513.23,644.11]],"from":3.805,"to":3.895},{"word":"rimi","kind":"tail","d":"M295.96,110.35c-.63.25-3.24.68-3.24.68-1.05.2-1.5-.62-1.51-1.07l.03-7.65c0-.7.92-1.35,1.61-1.68l5.23-2.52c2.47-1.19,5.23-1.9,8.14-2.29,4.1-.55,8.18-.04,11.97,1.4,4.55,1.73,9.28,2.97,14.45,2.6.19-.01.37-.04.55-.07l4.46-.74c1.76-.29,3.32-1.13,4.58-2.1l1.93-1.49c.41-.33,2.16-.64,2.37,1.25l.44,5.02c.24,2.37-1.06,4.63-3.22,5.64-2.54,1.19-5.53,1.61-8.8,1.34-2.97-.24-6.1-.23-8.85-1.1l-7.28-2.3c-4.6-1.45-11.71-.39-16.43,1.61-.27.11-.53.25-.78.41l-2.88,1.81c-.28.18-.58.33-.89.45l-1.9.77Z","tx":-154.71,"ty":0.0,"s":0.1304,"x0":497.2435,"y0":642,"vbY":44.0,"bbox":[515.05,648.67,522.32,650.75],"draw":[[515.05,649.71],[518.69,649.71],[522.32,649.71]],"from":3.92,"to":4.02},{"word":"pomo","kind":"body","d":"M162.86,130.25c-2.62,2.46-5.95,3.19-9.35,3.33l-5.29-.14c-4-.1-7.44-1.73-10.72-4.02l-2.75-1.92c-1.21-.84-2.27-1.8-3.18-2.95l-2.38-3.02-1.87-3.02-2.89-6.69c-.76-1.75-.78-3.65-.94-5.53-.32-3.91.65-7.53,2.69-10.87l1.21-1.97,2.62-3.31,6.21-7.55,2.2-2.22c2.65-2.02,5.75-3.5,9.04-4.1,2.03-.37,4.13-.21,6.18,0l2.05.58c1.05.3,1.9.78,2.83,1.3l2.71,1.5,2.57,1.59,2.1,1.53,2.64,2.61c1,.99,2.32,2.11,2.92,3.4l2.42,5.2c1.13,2.43,1.01,5.21.95,7.89-.05,2.47-.86,4.62-1.7,6.89-1.35,3.63-2.24,7.26-3.27,11-.36,1.3-.66,2.9-1.38,3.96l-2.3,3.4-3.33,3.12Z","tx":-105.83,"ty":-0.58,"s":0.1304,"x0":524.3261,"y0":642,"vbY":44.0,"bbox":[526.62,646.11,533.33,653.61],"draw":[[527.63,650.61],[529.98,648.73],[532.66,649.86]],"from":4.095,"to":4.255},{"word":"pomo","kind":"mark","d":"M131.31,76.92c-2.65,5.73-8.15,8.48-14.69,7.74-3.41-.38-6.12-2.18-7.86-5.13-3.36-5.7-4.55-12.93,0-17.87,3.39-3.68,10.05-6.83,14.43-5.03.28.12.56.23.85.33,1.44.5,2.72,1.16,3.89,1.98,1.97,1.38,3.32,3.49,3.78,5.85l.73,3.82c.2,1.04.22,2.1.06,3.14-.28,1.78-.45,3.57-1.19,5.17ZM123.44,67.74c-.79-1.84-3.98-3.07-5.68-2.41-3.22,1.25-3.68,4.9-2.53,7.67.79,1.9,1.99,3.77,4.38,3.83,3.61.08,5.32-5.62,3.83-9.09Z","tx":-105.83,"ty":-0.58,"s":0.1304,"x0":524.3261,"y0":642,"vbY":44.0,"bbox":[524.32,643.51,527.82,647.24],"draw":[[524.32,645.38],[526.07,646.12],[527.82,645.38]],"from":4.28,"to":4.37},{"word":"pomo","kind":"body","d":"M265.49,131.8l-3.23.85c-5.06,1.33-9.72,1.14-14.63-.65-1.43-.52-2.94-.94-4.2-1.76l-3.32-2.17c-1.96-1.28-3.23-3.36-4.72-5.14-1.04-1.24-1.94-2.48-2.46-4.02-2.31-4.03-3.26-8.47-3.26-13.12,0-3.63.97-6.83,2.9-9.83l2.34-3.63,2.49-3.27,2.45-3.01,3.2-3.58c.9-1,2.12-1.91,3.26-2.69,2.41-1.65,6.15-2.72,9.15-3.22,2.17-.36,4.25.27,6.15,1.12l3.45,1.29,2.73,1.4,2.85,1.84,3.42,2.83,3.34,3.46c1.28,1.32,2.19,2.8,3.17,4.37l2.29,3.67c1.26,2.02,1.89,4.22,1.82,6.66-.13,4.79-.79,9.4-2.37,13.92-.59,1.7-3.57,6.03-5.08,7.4l-3.14,2.83-2.79,1.9-2.82,1.6-2.97.98Z","tx":-146.67,"ty":-0.5,"s":0.1304,"x0":524.3261,"y0":642,"vbY":44.0,"bbox":[535.15,646.17,542.33,653.61],"draw":[[536.23,650.63],[538.74,648.77],[541.61,649.89]],"from":4.395,"to":4.555},{"word":"pomo","kind":"mark","d":"M254.56,56.79c.14-.07.29-.1.44-.07l6.38,1.15.14.02.14.02h0c1.29.14,2.06,1.5,1.53,2.68l-.82,1.81-.02.05-.02.05h0c-.18.43-.58.72-1.04.79l-8.67,1.52c-.12.02-.25,0-.35-.08h0c-.19-.13-.27-.38-.18-.6.39-1.01.78-2.06,1.14-3.19.02-.05.03-.11.05-.17l.81-3.43c.05-.22.2-.41.4-.51l.09-.05ZM253.04,49.21c-2.34,0-4.42,1.55-5.13,3.81l-1.77,5.6c-.85,2.7-2.02,5.17-2.86,7.77-.95,2.94,1.24,5.95,4.32,5.95.01,0,.03,0,.04,0,.12,0,.23,0,.35-.02l4.94-.42,9.95-1.3c2.68-.35,4.97-2.08,6.05-4.56l.25-.57,2.86-6.34h0c1.51-3.55-.79-7.55-4.62-8.06-.45-.06-.91-.11-1.38-.17l-3.55-.39-7.52-1.12c-.54-.08-1.08-.13-1.63-.17-.1,0-.2,0-.3,0h0Z","tx":-146.67,"ty":-0.5,"s":0.1304,"x0":524.3261,"y0":642,"vbY":44.0,"bbox":[536.9,642.61,540.74,645.63],"draw":[[536.9,644.12],[538.82,644.73],[540.74,644.12]],"from":4.58,"to":4.67},{"word":"pomo","kind":"tail","d":"M307.53,133.69l-4.56.08s-.1,0-.14,0l-3.17-.21c-1.64-.11-2.72-1.77-2.15-3.31l.58-1.56c.05-.12.08-.25.11-.38l.95-4.84s.02-.07.03-.11c1.11-4.06,1.84-8.02,2.35-12.23s2.13-8.05,3.4-12.09l2.52-8.06,2.84-9.88c.21-1.16.66-2.51,1.79-2.58l5.14-.48,2.32-.13c1.25-.07,2.17,1.17,1.71,2.33-.42,1.07-.64,2.16-.74,3.46l-.56,7.48c-.15,1.99-.6,3.95-1.39,5.78-2.05,4.79-2.62,9.72-2.89,14.78-.13,2.41-.78,4.57-1.41,6.86l-2.33,8.46s-.02.06-.02.1l-1.1,5.15c-.17.8-.88,1.37-1.7,1.37h-1.58Z","tx":-145.37,"ty":0.0,"s":0.1304,"x0":524.3261,"y0":642,"vbY":44.0,"bbox":[544.15,646.42,547.28,653.71],"draw":[[545.72,646.42],[545.72,650.07],[545.72,653.71]],"from":4.695,"to":4.795},{"word":"pomo","kind":"tail","d":"M328.22,113.39c-.12.51-.58.85-1.1.85-2.74-.01-4.3.81-7.05.81-.85,0-1.48-.86-1.24-1.61l1.18-5.58c.47-2.4.31-4.56,1.21-6.83l1-2.52c.14-.35.44-.61.81-.68l2.55-.54c1.71-.36,3.32-.71,4.98-.7,1.3,0,2.37,1.05,2.42,2.35.03.87-.02,1.71-.31,2.3l-1.95,4.11c-1.1,2.31-2.01,4.72-2.31,7.23,0,.04-.01.07-.02.11l-.17.7Z","tx":-145.37,"ty":0.0,"s":0.1304,"x0":524.3261,"y0":642,"vbY":44.0,"bbox":[546.94,648.86,548.8,651.27],"draw":[[547.87,648.86],[547.87,650.06],[547.87,651.27]],"from":4.82,"to":4.92}];

  function poseAt(x, y) {
    let lo = -16, hi = 16;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const a = mid * Math.PI / 180;
      const yy = PENCIL_ROOT[1] + vx * Math.sin(a) + vy * Math.cos(a);
      if (yy > y) lo = mid; else hi = mid;
    }
    const rot = (lo + hi) / 2;
    const a = rot * Math.PI / 180;
    const x0 = PENCIL_ROOT[0] + vx * Math.cos(a) - vy * Math.sin(a);
    return { rot, slide: x - x0 };
  }

  const armRotKeys = [[0, 0]];
  const armSlideKeys = [[0, 0]];
  const wLeanKeys = [[0, 0]];
  const wHeadKeys = [[0, 0]];
  const penDown = [];
  let restRot = 0;

  const byPhrase = [
    MOI_PARTS.filter((p) => p.word === 'kokomo'),
    MOI_PARTS.filter((p) => p.word === 'rimi' || p.word === 'pomo'),
  ];

  function dropLate(keys, limit) {
    while (keys.length > 1 && keys[keys.length - 1][0] > limit) keys.pop();
  }

  T.phrases.forEach(({ at }, i) => {
    const parts = byPhrase[i];
    const first = poseAt(parts[0].draw[0][0], parts[0].draw[0][1]);
    const plant = parts[0].from;
    hold(armRotKeys, Math.max(armRotKeys[armRotKeys.length - 1][0], at - 0.45));
    const approach = Math.min(at + 0.22, plant - 0.02);
    armRotKeys.push([at, restRot + LIFT, easeInOut], [approach, restRot + LIFT], [plant, first.rot, easeIn]);
    hold(armSlideKeys, Math.max(armSlideKeys[armSlideKeys.length - 1][0], at - 0.45));
    armSlideKeys.push([at, first.slide, easeInOut], [approach, first.slide], [plant, first.slide]);
    for (const part of parts) {
      const pts = part.draw;
      const dur = part.to - part.from;
      for (let k = 0; k < pts.length; k++) {
        const pose = poseAt(pts[k][0], pts[k][1]);
        const tk = part.from + dur * (k / Math.max(1, pts.length - 1));
        const ease = k === 0 ? easeIn : (k === pts.length - 1 ? easeOut : linear);
        armRotKeys.push([tk, pose.rot, ease]);
        armSlideKeys.push([tk, pose.slide, ease]);
      }
      penDown.push([part.from, part.to]);
    }
    const end = parts[parts.length - 1].to;
    // t138u install fix: rimi now starts at 3.32, before phrase 2's lean anchor (3.48) and
    // right after kokomo's settle keys, so track() threw. Drop the settle keys that no longer
    // fit and anchor no later than the first stroke; lean and head hold the writing pose
    // from kokomo into rimi.
    const leanAnchor = Math.min(at + 0.28, plant - 0.02);
    dropLate(wLeanKeys, leanAnchor);
    hold(wLeanKeys, leanAnchor);
    wLeanKeys.push([plant, -0.3, easeIn], [end + 0.15, -0.3], [end + 0.35, 0, easeInOut]);
    dropLate(wHeadKeys, at - 0.2);
    hold(wHeadKeys, at - 0.2);
    wHeadKeys.push([plant, -0.6, easeInOut], [end + 0.12, -0.6], [end + 0.35, 0, easeInOut]);
    const last = parts[parts.length - 1].draw;
    const lastPt = last[last.length - 1];
    restRot = poseAt(lastPt[0], lastPt[1]).rot;
  });
  // Drop phrase-2 settle keys that would land after T.finish, then add the look-over.
  dropLate(wLeanKeys, T.finish);
  dropLate(wHeadKeys, T.finish);
  dropLate(armRotKeys, T.finish);
  dropLate(armSlideKeys, T.finish);
  hold(armRotKeys, T.finish);
  armRotKeys.push([T.finish + 0.55, 4.2, easeInOut]);
  hold(armSlideKeys, T.finish);
  armSlideKeys.push([T.finish + 0.55, 0, easeInOut]);
  hold(wLeanKeys, T.finish);
  wLeanKeys.push([T.finish + 0.9, 0.45, easeInOut]);
  hold(wHeadKeys, T.finish + 0.15);
  wHeadKeys.push([T.finish + 1.0, 1.6, easeInOut]);

  const tr = {
    armRot: track(armRotKeys),
    armSlide: track(armSlideKeys),
    wLean: track(wLeanKeys),
    wHead: track(wHeadKeys),
    // The cabin page turns over the same 1.1 s the fade to black used to take.
    flip: track([[T.veilOut, 0], [T.cut + 0.7, 1, easeInOut]]),

    // Beat 2 — one decelerating glide in from behind the right door post, then the rider
    // settles: leaning back while moving, a single forward follow-through on the stop.
    rideX: track([[T.ride, 640], [T.ride + 3.2, 0, easeOut]]),
    riderLean: track([[T.ride, 1.5], [T.ride + 2.0, 1.5], [T.ride + 3.0, -1.0, easeInOut], [T.ride + 3.9, 0, easeInOut]]),
    riderAlpha: track([[T.dismount, 1], [T.dismount + 0.35, 0, linear]]),
    kAlpha: track([[T.dismount + 0.15, 0], [T.dismount + 0.6, 1, linear]]),
    kX: track([[T.dismount + 0.15, 80], [T.dismount + 1.0, 0, easeOut]]),

    // Beat 3 — lean back (anticipation), rap, recover; then react to the door and offer.
    kLean: track([
      // The contact frame is the approved lookdev pose, so the lean returns to 0 on each rap.
      [T.knock1, 0], [T.knock1 + 0.32, 1.0, easeInOut], [STRIKE1, 0, easeIn], [STRIKE1 + 0.14, 0],
      [T.knock2 + 0.26, 1.0, easeInOut], [STRIKE2, 0, easeIn], [STRIKE2 + 0.14, 0],
      [T.door + 0.3, 0], [T.door + 1.0, 0.35, easeInOut],
      [T.offer, 0.35], [T.offer + 0.5, 0, easeInOut],
    ]),
    kArmUp: track([
      [T.knock1, 0], [T.knock1 + 0.32, 9, easeInOut], [STRIKE1, 9], [STRIKE1 + STRIKE_HOLD, 4, linear],
      [T.knock2 + 0.26, 9, easeInOut], [STRIKE2, 9], [STRIKE2 + STRIKE_HOLD, 4, linear],
      [STRIKE2 + 0.8, 0, easeInOut],
    ]),
    kHead: track([
      [STRIKE2 + 0.3, 0], [STRIKE2 + 0.95, 1.0, easeInOut],
      [T.door + 0.4, 1.0], [T.door + 1.1, 0, easeInOut],
      [T.offer, 0], [T.offer + 0.5, 0, easeInOut],
    ]),
    door: track([[T.door, 0], [T.door + 1.3, 76, easeInOut]]),
    armsToOffer: track([[T.offer, 0], [T.offer + 0.14, 1, linear]]),
    offer: track([[T.offer, 0], [T.offer + 0.65, 1, easeOut]]),
    // The doorway page turns across the change of pose, on the story clock.
    turn2: track([[T.offer - 0.3, 0], [T.offer + 0.85, 1, easeInOut]]),
    hint: track([[T.hint, 0], [T.hint + 0.4, 1, linear]]),

    // Beat 4 — times relative to the tap.
    envelopeOut: track([[0, 0], [0.22, 1, easeOut]]),
    envelopeAlpha: track([[0, 1], [0.22, 0, linear]]),
    armsToWave: track([[0, 0], [0.22, 1, linear]]),
    card: track([[0.35, 0], [1.0, 1, easeOut]]),
    letter: track([[1.05, 0], [1.95, 1, easeInOut]]),   // the letter's lower half unfolds
    replay: track([[2.2, 0], [2.6, 1, linear]]),
    wave: track([
      [0, 0], [0.3, -10, easeInOut], [0.6, 6, easeInOut], [0.9, -10, easeInOut],
      [1.2, 6, easeInOut], [1.5, -8, easeInOut], [1.9, 0, easeInOut],
    ]),
  };
  const WAVE_START = 2.0;
  const WAVE_CYCLE = 4.4;
  const WAVE_SWING = 0.9;                       // degrees per unit of the wave track (−10…6)

  // Acted blinks on the story clock: [time, closed seconds].
  const STORY_BLINKS = [
    [2.35, 0.14], [T.finish + 0.85, 0.28],
    [T.ride + 3.9, 0.14], [STRIKE2 + 0.9, 0.14], [T.offer + 0.95, 0.14],
  ];
  const storyBlink = (t) => STORY_BLINKS.some(([at, len]) => t >= at && t < at + len);
  // Sound effects on the story clock: [time, effect, …arguments].
  const SOUND_CUES = [
    ...penDown.map(([from, to]) => [from, 'scratch', to - from]),
    [T.veilOut + 0.1, 'pageTurn'],
    [STRIKE1, 'knock'], [STRIKE2, 'knock'],
    [T.door, 'door'],
    [T.offer - 0.2, 'pageTurn'],
    [T.wait + 1.05, 'unfold'],              // after the tap, as the letter falls open
  ];
  const CRACKLES = 3.2;                     // spits from the fire per second, on average

  // ---------- ambient tuning ----------
  const FLAME_FRAME = 0.14;
  const GLOW = { base: 0.95, swing: 0.04, period: 3.1, ripple: 0.01, ripplePeriod: 1.4 };
  const BREATH = { amount: 0.0035, period: 4.2 };
  const BLINK = { closed: 0.13, minGap: 4.2, maxGap: 8.5, doubleChance: 0.1, doubleGap: 0.32 };

  // ---------- handwriting: the ink is exactly where the pencil tip has been ----------
  function tipAt(t) {
    const a = tr.armRot(t) * Math.PI / 180;
    const vx = PENCIL_TIP[0] - PENCIL_ROOT[0];
    const vy = PENCIL_TIP[1] - PENCIL_ROOT[1];
    return [
      PENCIL_ROOT[0] + vx * Math.cos(a) - vy * Math.sin(a) + tr.armSlide(t),
      PENCIL_ROOT[1] + vx * Math.sin(a) + vy * Math.cos(a),
    ];
  }
  const inkLayer = $('#ink');
  const inkNS = 'http://www.w3.org/2000/svg';
  const inkDefs = document.createElementNS(inkNS, 'defs');
  inkLayer.appendChild(inkDefs);
  const moiInk = MOI_PARTS.map((part, i) => {
    const [x0, y0, x1, y1] = part.bbox;
    const pad = 2;
    const clip = document.createElementNS(inkNS, 'clipPath');
    clip.setAttribute('id', 'moi-clip-' + i);
    clip.setAttribute('clipPathUnits', 'userSpaceOnUse');
    const rect = document.createElementNS(inkNS, 'rect');
    rect.setAttribute('x', (x0 - pad).toFixed(2));
    rect.setAttribute('y', (y0 - pad).toFixed(2));
    rect.setAttribute('width', '0');
    rect.setAttribute('height', (y1 - y0 + pad * 2).toFixed(2));
    clip.appendChild(rect);
    inkDefs.appendChild(clip);
    const wrap = document.createElementNS(inkNS, 'g');
    wrap.setAttribute('clip-path', 'url(#moi-clip-' + i + ')');
    const g = document.createElementNS(inkNS, 'g');
    g.setAttribute('transform', `translate(${part.x0},${part.y0 - part.vbY * part.s}) scale(${part.s}) translate(${part.tx},${part.ty})`);
    const path = document.createElementNS(inkNS, 'path');
    path.setAttribute('d', part.d);
    path.setAttribute('class', 'moi-ink');
    g.appendChild(path);
    wrap.appendChild(g);
    inkLayer.appendChild(wrap);
    return { part, rect, x0: x0 - pad, full: x1 - x0 + pad * 2, shown: -1 };
  });
  function drawInk(t) {
    for (const g of moiInk) {
      let p = 0;
      if (t >= g.part.to) p = 1;
      else if (t > g.part.from) p = (t - g.part.from) / (g.part.to - g.part.from);
      if (p === g.shown) continue;
      g.shown = p;
      g.rect.setAttribute('width', (g.full * p).toFixed(2));
    }
  }

  // ---------- snow ----------
  function mulberry32(seed) {
    return () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let v = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
      return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
    };
  }
  const MARGIN = 14;   // flakes wrap just outside the region, out of sight

  /* A field of flakes clipped to a mask PNG's alpha. `region` is the mask's bounds in stage
     px; flake positions are a pure function of the clock, so a pause resumes seamlessly. */
  function makeSnow({ canvas, maskSrc, region, layers, seed, fadeY }) {
    const ctx = canvas.getContext('2d');
    const scale = canvas.width / region.w;
    const rand = mulberry32(seed);
    const between = ([lo, hi]) => lo + (hi - lo) * rand();
    const spanX = region.w + MARGIN * 2;
    const spanY = region.h + MARGIN * 2;
    const wrap = (v, span) => ((v % span) + span) % span - MARGIN;
    const flakes = layers.flatMap((layer) =>
      Array.from({ length: layer.count }, () => ({
        layer,
        x0: rand() * spanX,
        y0: rand() * spanY,
        r: between(layer.r),
        fall: between(layer.fall),
        sway: between(layer.sway),
        swayRate: 0.5 + rand() * 0.9,
        phase: rand() * Math.PI * 2,
      })));
    const mask = new Image();
    let maskReady = false;
    const loaded = new Promise((res) => {
      mask.onload = () => { maskReady = true; res(); };
      mask.onerror = res;
      mask.src = maskSrc;
    });

    function clear() {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    function draw(t) {
      clear();
      if (!maskReady) return;                 // never draw unclipped snow
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      for (const f of flakes) {
        const x = wrap(f.x0 + f.layer.drift * t + f.sway * Math.sin(f.swayRate * t + f.phase), spanX);
        const y = wrap(f.y0 + f.fall * t, spanY);
        // Optional fade-out band (stage y) so flakes melt away before the ground.
        const fade = fadeY ? Math.min(1, Math.max(0, (fadeY[1] - (y + region.y)) / (fadeY[1] - fadeY[0]))) : 1;
        if (fade <= 0) continue;
        ctx.globalAlpha = f.layer.alpha * fade;
        ctx.fillStyle = f.layer.color;
        ctx.beginPath();
        ctx.arc(x, y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.imageSmoothingEnabled = false;
      // Four copies shifted by one stage pixel intersect to a mask pulled in from its edges,
      // so resampling at any stage size cannot bleed onto frames, curtains or posts.
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.drawImage(mask, region.x, region.y, region.w, region.h,
          dx * scale, dy * scale, canvas.width, canvas.height);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    return { draw, clear, loaded };
  }

  const windowSnow = makeSnow({
    canvas: $('#snow-window'),
    maskSrc: 'assets-lookdev/mask-window.png?v=a2',
    region: { x: 108, y: 24, w: 309, h: 359 },
    seed: 20261225,
    layers: [
      { count: 30, r: [1.1, 1.7], fall: [13, 20], drift: -3, sway: [2, 5], alpha: 0.6, color: '#dbe6f6' },
      { count: 18, r: [2.0, 2.8], fall: [26, 36], drift: -6, sway: [4, 8], alpha: 0.82, color: '#f1f6fd' },
      { count: 9, r: [3.2, 4.3], fall: [46, 62], drift: -10, sway: [6, 11], alpha: 0.96, color: '#ffffff' },
    ],
  });
  const doorSnow = makeSnow({
    canvas: $('#snow-door'),
    maskSrc: 'assets-lookdev/mask-doorway.png?v=a2',
    region: { x: 0, y: 0, w: W, h: H },
    seed: 20261226,
    fadeY: [640, 770],
    layers: [
      { count: 64, r: [1.6, 2.4], fall: [16, 26], drift: -4, sway: [3, 7], alpha: 0.6, color: '#dbe6f6' },
      { count: 36, r: [2.8, 3.9], fall: [34, 48], drift: -8, sway: [5, 10], alpha: 0.82, color: '#f1f6fd' },
      { count: 16, r: [4.6, 6.2], fall: [60, 84], drift: -13, sway: [8, 14], alpha: 0.95, color: '#ffffff' },
    ],
  });

  // The last page shows the same doorway: same seed, so the snow carries across the page turn.
  const doorSnow2 = makeSnow({
    canvas: $('#snow-door2'),
    maskSrc: 'assets-lookdev/mask-doorway.png?v=a2',
    region: { x: 0, y: 0, w: W, h: H },
    seed: 20261226,
    fadeY: [640, 770],
    layers: [
      { count: 64, r: [1.6, 2.4], fall: [16, 26], drift: -4, sway: [3, 7], alpha: 0.6, color: '#dbe6f6' },
      { count: 36, r: [2.8, 3.9], fall: [34, 48], drift: -8, sway: [5, 10], alpha: 0.82, color: '#f1f6fd' },
      { count: 16, r: [4.6, 6.2], fall: [60, 84], drift: -13, sway: [8, 14], alpha: 0.95, color: '#ffffff' },
    ],
  });

  // ---------- elements ----------
  const stage = $('#stage');
  const el = {
    glow: $('#glow'), flames: $$('.flame'), cabin: $('#cabin'), porch: $('#porch'),
    pageCabin: $('#page-cabin'), pagePorch: $('#page-porch'), leafLeft: $('#leaf-left'),
    pageLetter: $('#page-letter'), porchBack: $('#page-porch > .page-back'), porchDim: $('#porch-dim'),
    letterShade: $('#letter-shade'), fChar: $('#f-char'),
    fOffer: $('#f-pose-offer'), fWave: $('#f-pose-wave'), fArm: $('#f-arm'),
    cabinBack: $('#page-cabin > .page-back'), cabinDim: $('#cabin-dim'), flipShade: $('#flip-shade'),
    cover: $('#cover'), coverBack: $('#cover > .page-back'), coverDim: $('#cover-dim'),
    coverShade: $('#cover-shade'), coverHint: $('#cover-hint'), gloss: $('#gloss'),
    foils: $$('.foil'), flap: $('#letter-flap'), flapBack: $('#letter-backface'),
    smallprint: $('#smallprint'), frame: $('#frame'),
    ride2: $('#ride-clip2 > .cutout'),
    camCabin: $('#cam-cabin'), camPorch: $('#cam-porch'), camPorch2: $('#cam-porch2'),
    wHead: $('#w-head'), wArm: $('#w-arm-pencil'),
    ride: $('#ride'), rider: $('#rider'), kShadow: $('#k-shadow'), door: $('#door'),
    kChar: $('#k-char'), kHead: $('#k-head'), envelope: $('#envelope'),
    armEnvelope: $('#k-arm-envelope'), armUp: $('#k-arm-up'), armKnock: $('#k-arm-knock'),
    marks: $('#k-marks'), armsOffer: $('#k-arms-offer'),
    poseHeld: $('#k-pose-held'), poseOffer: $('#k-pose-offer'), offerFigure: $('#offer-figure'),
    poseWave: $('#k-pose-wave'),
    hit: $('#envelope-hit'), hint: $('#hint'), moilangOffer: $('#moilang-offer'),
    card: $('#card'), replay: $('#btn-replay'),
    pause: $('#btn-pause'),
  };
  const px = (v) => `${(v / W * 100).toFixed(4)}%`;
  const py = (v) => `${(v / H * 100).toFixed(4)}%`;
  const show = (node, alpha) => {
    node.style.opacity = alpha.toFixed(3);
    node.style.visibility = alpha > 0.001 ? 'inherit' : 'hidden';
  };

  const frozenAt = params.has('t') ? Math.max(0, parseFloat(params.get('t')) || 0) : null;
  const forceBlink = params.get('blink') === '1';
  // A frozen frame (?t=) is for stills: nothing fades in, so a screenshot is never mid-fade.
  if (frozenAt !== null) document.documentElement.dataset.still = '';
  const motionQuery = matchMedia('(prefers-reduced-motion: reduce)');
  const reducedMotion = () => params.get('rm') === '1' || motionQuery.matches;

  // ---------- layout ----------
  // An upright window gets the portrait card (style.css, [data-layout="portrait"]): the page is
  // 3:4 and each picture shows a 768-px-wide part of the 1536-px canvas. ?layout= forces one.
  const portraitQuery = matchMedia('(max-aspect-ratio: 4/5)');
  const forcedLayout = ['portrait', 'landscape'].includes(params.get('layout')) ? params.get('layout') : null;
  let portrait = false;
  function setLayout() {
    portrait = forcedLayout ? forcedLayout === 'portrait' : portraitQuery.matches;
    document.documentElement.dataset.layout = portrait ? 'portrait' : 'landscape';
  }
  setLayout();
  // The camera: the canvas x at the left edge of the portrait picture, per page.
  const CAM = {
    cabin: 392,                         // the pencil on the paper … COCOMO … the tree
    // The doorway: on the chassis as it glides in, across with COCOMO to the door for the
    // knock, then centred on COCOMO as the door opens.
    porch: track([
      [T.ride, 768], [T.dismount - 0.2, 768], [T.dismount + 1.5, 40, easeInOut],
      [T.door + 0.1, 40], [T.door + 1.3, 141, easeInOut],
    ]),
    letter: 141,                        // COCOMO in the middle
    RIDE_SCALE: 0.8,                    // the chassis and its rider are drawn large: smaller in the narrow picture
    LETTER_LIFT: 0.15,                  // the card moves up by this share of its height for the letter
  };
  const forcedCam = params.has('cam') ? parseFloat(params.get('cam')) || 0 : null;
  const rideScale = () => (portrait ? ` scale(${CAM.RIDE_SCALE})` : '');
  const camShift = (x) => (portrait ? `translateX(${px(-(forcedCam ?? x))})` : 'none');

  // ---------- state ----------
  let story = frozenAt ?? 0;
  let ambient = frozenAt ?? 0;
  let opened = frozenAt !== null && frozenAt > T.wait;

  // ---------- pages ----------
  // The cover's own clock: 0 shut … 1 open. `coverDir` is +1 while it opens, −1 while Replay
  // shuts it. The story runs only once the cover is at least half open.
  const COVER_TIME = 1.2;
  let coverOpen = frozenAt !== null ? 1 : 0;
  if (params.has('cover')) coverOpen = Math.min(1, Math.max(0, parseFloat(params.get('cover')) || 0));
  let coverDir = 0;
  let hover = 0;            // eased 0–1: pointer or focus on the shut cover
  let hoverTarget = 0;
  // x, y: over the page, as shares of it (for the lamp); vx, vy: −1…1 across the window (tilt).
  const pointer = { on: false, x: 0.5, y: 0.4, vx: 0, vy: 0 };
  let tiltX = 0;
  const CARD_LEAN = 7;      // the card lies on the table, seen from a little above its near edge
  let tiltY = 0;

  // How far the card slides right as it opens, so a strip of the left-hand page shows even on
  // a narrow window. On a wide one the table already has room for it.
  let cardW = 0;
  let slide = 0;
  function measure() {
    cardW = stage.offsetWidth;
    const margin = (el.frame.clientWidth - cardW) / 2;
    slide = Math.max(0, Math.min(0.14 * cardW - margin, margin - 8));
  }

  const PAGE_EYE = 4;       // perspective distance, in page widths
  const PAGE_REST = 156;    // a turned page does not lie flat: it rests 24° up off the table
  const PAGE_MELT = 0.94;   // share of a turn after which the page fades into the left-hand page
  /* Turn `page` about the spine by k: 0 flat on the right … 1 at rest on the left (PAGE_REST),
     where it is hidden (the left-hand page, standing at the same angle, takes its place). Its back shows past edge-on; it
     darkens as it turns from the light and throws a shadow on the page beneath until it is
     edge-on. Reduced motion fades instead. */
  function turnPage(page, back, dim, shade, k, extraDeg = 0) {
    const visible = k < 0.999;
    page.style.visibility = visible ? 'visible' : 'hidden';
    shade.style.visibility = 'hidden';
    if (!visible) return;
    if (reducedMotion()) {
      page.style.transform = 'none';
      page.style.opacity = (1 - k).toFixed(3);
      back.style.opacity = '0';
      dim.style.opacity = '0';
      return;
    }
    const deg = Math.min(PAGE_REST, PAGE_REST * k + extraDeg);
    const a = deg * Math.PI / 180;
    // Over the last of the turn the page melts into the left-hand page standing under it,
    // so the hand-over to that page is not a jump in shade or outline.
    page.style.opacity = (1 - easeInOut(Math.min(1, Math.max(0, (k - PAGE_MELT) / (0.999 - PAGE_MELT))))).toFixed(3);
    page.style.transform = `perspective(${PAGE_EYE * 100}cqw) rotateY(${(-deg).toFixed(3)}deg)`;
    back.style.opacity = deg > 90 ? '1' : '0';
    dim.style.opacity = (0.3 * Math.sin(a)).toFixed(3);
    if (deg > 0.5 && deg < 90) {
      // Where the page's free edge lands on the page beneath, as a share of its width.
      const edge = Math.min(1, PAGE_EYE * Math.cos(a) / (PAGE_EYE - Math.sin(a)));
      shade.style.visibility = 'visible';
      shade.style.opacity = Math.min(1, 3 * Math.sin(a)).toFixed(3);
      shade.style.transform = `translateX(${(edge * 100).toFixed(3)}%)`;
      shade.style.setProperty('--over', `${(edge * 100).toFixed(3)}%`);
    }
  }
  let closedUntil = -1;
  let nextBlink = BLINK.minGap;

  function idleBlink(t) {
    if (frozenAt !== null) return false;
    if (t >= nextBlink) {
      closedUntil = t + BLINK.closed;
      nextBlink = Math.random() < BLINK.doubleChance
        ? closedUntil + BLINK.doubleGap
        : t + BLINK.minGap + Math.random() * (BLINK.maxGap - BLINK.minGap);
    }
    return t < closedUntil;
  }

  let shownFlame = 0;

  /* `rest` renders the writing still: eyes open, flame frame 1, steady glow, no moving snow. */
  function render(rest = false) {
    const s = story;
    const a = ambient;
    const tau = Math.PI * 2;
    const breath = rest ? 0 : BREATH.amount * (0.5 - 0.5 * Math.cos(tau * a / BREATH.period));
    const closed = rest ? false : (forceBlink || storyBlink(s) || idleBlink(a));
    const scene = s < T.cut ? 'cabin' : 'porch';
    const flip = tr.flip(s);                  // 0 cabin page flat … 1 turned away
    const cabinShown = flip < 0.999;
    const porchShown = flip > 0;
    const state = opened ? 'card' : (s >= T.wait ? 'wait' : 'play');

    if (stage.dataset.scene !== scene) stage.dataset.scene = scene;
    if (stage.dataset.state !== state) {
      stage.dataset.state = state;
      el.hit.tabIndex = state === 'wait' ? 0 : -1;
    }
    // Pages, bottom to top: the last page, the doorway page over it, the cabin page over that.
    const o = opened ? s - T.wait : -1;       // seconds since the envelope was tapped
    const turn2 = tr.turn2(s);                // 0 doorway page flat … 1 turned away
    el.pageLetter.style.visibility = turn2 > 0 ? 'visible' : 'hidden';
    turnPage(el.pagePorch, el.porchBack, el.porchDim, el.letterShade, turn2);
    if (!porchShown) el.pagePorch.style.visibility = 'hidden';
    turnPage(el.pageCabin, el.cabinBack, el.cabinDim, el.flipShade, flip);

    // Cover: shut, it stands a little ajar and lifts toward the pointer.
    const still = rest || reducedMotion();
    const ajar = coverOpen === 0 && !still ? 0.7 + 0.45 * Math.sin(tau * a / 3.8) + 7 * hover : 0;
    const openK = easeInOut(coverOpen);
    turnPage(el.cover, el.coverBack, el.coverDim, el.coverShade, openK, ajar);
    // Once the cover is down on the left, the bare left-hand page stands in for it.
    // It comes up under the cover before the cover starts to melt into it (PAGE_MELT), so
    // there is never a frame with no left-hand page: that gap showed as a flash.
    show(el.leafLeft, Math.min(1, Math.max(0, (openK - 0.8) / (PAGE_MELT - 0.8))));
    el.coverHint.style.opacity = coverOpen === 0 && !coverDir ? '1' : '0';

    // The card slides right as it opens and tips a little toward the pointer.
    const lift = portrait && o >= 0 ? -CAM.LETTER_LIFT * stage.offsetHeight * tr.letter(o) * openK : 0;
    el.camCabin.style.transform = camShift(CAM.cabin);
    el.camPorch.style.transform = camShift(CAM.porch(s));
    el.camPorch2.style.transform = camShift(CAM.letter);
    el.ride2.style.transform = rideScale() || 'none';
    stage.style.transform = `translate(${(slide * openK).toFixed(2)}px, ${lift.toFixed(2)}px) `
      + `perspective(${(cardW * 2.6).toFixed(0)}px) rotateX(${(CARD_LEAN + tiltX).toFixed(3)}deg) rotateY(${tiltY.toFixed(3)}deg)`;

    // The lamp on the paper and the light on the foil follow the pointer, or wander without one.
    const mx = pointer.on ? pointer.x : 0.5 + 0.42 * Math.sin(tau * a / 5.2);
    const my = pointer.on ? pointer.y : 0.4;
    if (!rest) {
      for (const f of el.foils) f.style.setProperty('--mx', mx.toFixed(3));
      el.gloss.style.setProperty('--mx', mx.toFixed(3));
      el.gloss.style.setProperty('--my', my.toFixed(3));
    }

    // Prompts on the doorway page.
    el.hint.style.opacity = (opened ? 0 : tr.hint(s)).toFixed(3);
    if (el.moilangOffer) el.moilangOffer.style.opacity = (opened ? 0 : tr.offer(s)).toFixed(3);

    // The last page: the offer, then (once tapped) the wave beside the letter.
    if (turn2 > 0) {
      const waving = o >= 0 ? tr.armsToWave(o) : 0;
      show(el.fOffer, 1 - waving);
      show(el.fWave, waving);
      // The body only breathes; the raised arm waves about its base.
      const swing = params.has('arm') ? parseFloat(params.get('arm')) || 0
        : (!rest && o >= WAVE_START ? WAVE_SWING * tr.wave((o - WAVE_START) % WAVE_CYCLE) : 0);
      el.fArm.style.transform = `rotate(${swing.toFixed(3)}deg)`;
      el.fChar.style.transform = `scaleY(${(1 + breath).toFixed(5)})`;
      doorSnow2.draw(a);
    }
    const card = o >= 0 ? tr.card(o) : 0;
    show(el.card, card);
    el.card.style.translate = `0 ${((1 - card) * 14).toFixed(2)}px`;
    show(el.replay, o >= 0 ? tr.replay(o) : 0);
    // The letter's lower half swings down about the crease: 180° folded up … 0 flat.
    const unfold = o >= 0 ? tr.letter(o) : 0;
    if (reducedMotion()) {
      el.flap.style.transform = 'none';
      el.flap.style.opacity = unfold.toFixed(3);
      el.flapBack.style.opacity = '0';
    } else {
      const fold = 180 * (1 - unfold);
      el.flap.style.opacity = '1';
      el.flap.style.transform = `perspective(170cqw) rotateX(${fold.toFixed(3)}deg)`;
      el.flap.style.filter = `brightness(${(1 - 0.14 * Math.sin(fold * Math.PI / 180)).toFixed(3)})`;
      el.flapBack.style.opacity = fold > 90 ? '1' : '0';
    }
    el.smallprint.style.opacity = Math.max(0, (unfold - 0.8) / 0.2).toFixed(3);

    if (cabinShown) {
      const flame = rest ? 0 : Math.floor(a / FLAME_FRAME) % el.flames.length;
      if (flame !== shownFlame) {
        el.flames[shownFlame].classList.remove('on');
        el.flames[flame].classList.add('on');
        shownFlame = flame;
      }
      el.glow.style.opacity = rest ? 1 : (
        GLOW.base + GLOW.swing * Math.sin(tau * a / GLOW.period)
        + GLOW.ripple * Math.sin(tau * a / GLOW.ripplePeriod + 1)
      ).toFixed(3);

      el.cabin.classList.toggle('blink', closed);
      el.cabin.style.setProperty('--w-lean',
        `rotate(${tr.wLean(s).toFixed(3)}deg) scaleY(${(1 + breath).toFixed(5)})`);
      el.wHead.style.transform = `rotate(${tr.wHead(s).toFixed(3)}deg)`;
      el.wArm.style.transform = `translateX(${px(tr.armSlide(s))}) rotate(${tr.armRot(s).toFixed(3)}deg)`;
      drawInk(s);
      if (rest) windowSnow.clear(); else windowSnow.draw(a);
    }
    if (!porchShown || turn2 >= 0.999) return;

    // ----- doorway -----
    el.porch.classList.toggle('blink', closed);

    el.ride.style.transform = `translateX(${px(tr.rideX(s))})${rideScale()}`;
    show(el.rider, tr.riderAlpha(s));
    el.rider.style.transform = `rotate(${tr.riderLean(s).toFixed(3)}deg) scaleY(${(1 + breath).toFixed(5)})`;

    const standing = tr.kAlpha(s);
    show(el.kChar, standing);
    show(el.kShadow, standing);
    // This page keeps the held-envelope pose: the offer and the wave are on the last page.
    const toOffer = 0;
    const toWave = 0;
    const offerReady = !!(el.offerFigure && el.offerFigure.naturalWidth);
    const lean = tr.kLean(s) * (1 - (offerReady ? toOffer : 0)) * (1 - toWave);
    const headTilt = tr.kHead(s) * (1 - (offerReady ? toOffer : 0)) * (1 - toWave);
    el.kChar.style.transform =
      `translateX(${px(tr.kX(s))}) rotate(${lean.toFixed(3)}deg) scaleY(${(1 + breath).toFixed(5)})`;
    el.kHead.style.transform = `rotate(${headTilt.toFixed(3)}deg)`;

    // Door swings on its left edge; a little vertical growth sells the turn toward camera.
    const swing = tr.door(s) * Math.PI / 180;
    el.door.style.transform = `scale(${Math.cos(swing).toFixed(4)}, ${(1 + 0.05 * Math.sin(swing)).toFixed(4)})`;

    // Arms: ready pair → (contact frames) → offering pair → after tap, drop the
    // envelope (it becomes the greeting card) and switch to the no-envelope wave pose.
    const striking = (s >= STRIKE1 && s < STRIKE1 + STRIKE_HOLD) || (s >= STRIKE2 && s < STRIKE2 + STRIKE_HOLD);
    const marks = (s >= STRIKE1 && s < STRIKE1 + MARKS_HOLD) || (s >= STRIKE2 && s < STRIKE2 + MARKS_HOLD);
    show(el.poseHeld, standing * (1 - (offerReady ? toOffer : 0)) * (1 - toWave));
    show(el.poseOffer, offerReady ? standing * toOffer * (1 - toWave) : 0);
    show(el.poseWave, standing * toWave);
    show(el.armEnvelope, 1 - toOffer);
    show(el.armUp, striking ? 0 : 1 - toOffer);
    show(el.armKnock, striking ? 1 : 0);
    show(el.marks, marks ? 1 : 0);
    show(el.armsOffer, offerReady ? 0 : toOffer);
    el.armUp.style.transform = `rotate(${tr.kArmUp(s).toFixed(3)}deg)`;

    show(el.envelope, 1);

    doorSnow.draw(a);
  }

  // ---------- run / suspend ----------
  let userPaused = frozenAt !== null || reducedMotion();
  let rafId = 0;
  let last = null;

  const shouldRun = () => !userPaused && !document.hidden;
  const atRest = () => userPaused && reducedMotion() && story === 0 && frozenAt === null;

  function tick(now) {
    rafId = 0;
    if (!shouldRun()) return;
    // The first frame after a (re)start only sets the reference time: no jump, no negative step.
    const dt = last === null ? 0 : Math.min(Math.max((now - last) / 1000, 0), 0.05);
    last = now;
    ambient += dt;
    const before = story;
    hover += (hoverTarget - hover) * Math.min(1, dt * 7);
    // Tilt: toward the pointer, or a slow drift of its own.
    const still = reducedMotion();
    const wantY = still ? 0 : (pointer.on ? pointer.vx * 6 : 2.2 * Math.sin(ambient * 0.5));
    const wantX = still ? 0 : (pointer.on ? -pointer.vy * 4 : 1.2 * Math.sin(ambient * 0.37 + 1));
    tiltX += (wantX - tiltX) * Math.min(1, dt * 4);
    tiltY += (wantY - tiltY) * Math.min(1, dt * 4);
    if (coverDir) {
      coverOpen = Math.min(1, Math.max(0, coverOpen + coverDir * dt / COVER_TIME));
      if (coverOpen === 1) coverDir = 0;
      if (coverOpen === 0) {            // Replay has shut the book: back to the first page
        coverDir = 0;
        story = 0;
        opened = false;
      }
    }
    const reading = coverOpen >= 0.5 && coverDir >= 0;
    if (reading) story = opened ? story + dt : Math.min(story + dt, T.wait);
    for (const [at, name, ...args] of SOUND_CUES) if (before < at && story >= at) audio.play(name, ...args);
    // The fire spits while the cabin page is up; the wind rises as it turns to the doorway
    // and drops a little once the letter is being read.
    if (reading && story < T.cut && Math.random() < dt * CRACKLES) audio.play('crackle');
    audio.wind(reading ? tr.flip(story) * (opened ? 0.55 : 1) : 0);
    render();
    rafId = requestAnimationFrame(tick);
  }

  function sync() {
    el.pause.setAttribute('aria-pressed', String(userPaused));
    el.pause.setAttribute('aria-label', userPaused ? 'Play animation' : 'Pause animation');
    audio.setRunning(shouldRun());
    if (shouldRun()) {
      if (!rafId) {
        last = null;
        rafId = requestAnimationFrame(tick);
      }
    } else {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      render(atRest());
    }
  }

  function togglePause() { userPaused = !userPaused; sync(); }

  function openEnvelope() {
    if (opened || story < T.wait) return;
    opened = true;
    unlockAudio();
    audio.play('chime');
    audio.play('rustle');
    audio.speakMoi('11_fullname_kokomo');
    if (!shouldRun()) render();
  }

  function openCover() {
    if (coverOpen > 0 || coverDir) return;
    coverDir = 1;
    hoverTarget = 0;
    userPaused = false;
    unlockAudio();
    setTimeout(() => audio.play('pageTurn'), 90);   // the context needs a moment to resume
    sync();
  }

  // Replay shuts the book; the story rewinds once the cover is down (see tick).
  function replay() {
    if (coverDir) return;
    coverDir = -1;
    userPaused = false;
    audio.play('pageTurn');
    sync();
  }

  // Music starts at beat 1 and loops for the whole card. Try autoplay; if the
  // browser blocks it, the first pointer/key unlocks and the loop begins immediately.
  const unlockAudio = () => { audio.start(); audio.setRunning(shouldRun()); };
  unlockAudio();
  document.addEventListener('pointerdown', unlockAudio, { once: true });
  document.addEventListener('keydown', unlockAudio, { once: true });

  el.pause.addEventListener('click', togglePause);
  el.cover.addEventListener('click', openCover);
  for (const [type, v] of [['pointerenter', 1], ['pointerleave', 0], ['focus', 1], ['blur', 0]]) {
    el.cover.addEventListener(type, (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      hoverTarget = coverOpen === 0 && !coverDir ? v : 0;
    });
  }
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;      // touch has no resting pointer: let it drift
    const r = stage.getBoundingClientRect();
    pointer.on = true;
    pointer.x = (e.clientX - r.left) / r.width;
    pointer.y = (e.clientY - r.top) / r.height;
    pointer.vx = e.clientX / innerWidth * 2 - 1;
    pointer.vy = e.clientY / innerHeight * 2 - 1;
  });
  document.documentElement.addEventListener('pointerleave', () => { pointer.on = false; });
  const relayout = () => { setLayout(); measure(); if (!shouldRun()) render(atRest()); };
  window.addEventListener('resize', relayout);
  portraitQuery.addEventListener('change', relayout);
  el.hit.addEventListener('click', openEnvelope);
  el.replay.addEventListener('click', replay);
  $('#btn-music').addEventListener('click', (e) => {
    e.currentTarget.setAttribute('aria-pressed', String(audio.toggle()));
  });
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || (e.target instanceof Element && e.target.closest('button'))) return;
    e.preventDefault();
    togglePause();
  });
  document.addEventListener('visibilitychange', sync);
  motionQuery.addEventListener('change', () => { userPaused = reducedMotion(); sync(); });

  // ---------- boot: show the stage only once every layer is decoded ----------
  const ready = (img) => (img.complete && img.naturalWidth
    ? Promise.resolve()
    : new Promise((res) => { img.onload = img.onerror = res; }));

  Promise.all([...stage.querySelectorAll('img')].map(ready).concat(windowSnow.loaded, doorSnow.loaded, doorSnow2.loaded)).then(() => {
    measure();
    render(atRest());
    stage.dataset.ready = 'true';
    sync();
  });

  // Read-only handle for local QA.
  window.__card = {
    T,
    get story() { return story; },
    get ambient() { return ambient; },
    get running() { return rafId !== 0; },
    get paused() { return userPaused; },
    get opened() { return opened; },
    get coverOpen() { return coverOpen; },
  };
})();
