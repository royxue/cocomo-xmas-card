/* COCOMO Christmas card — sound effects, all synthesised (no audio files).
   CardSfx(ctx, out) returns the effects for one audio context; each takes the context time
   it should start at. main.js decides when to call them; the music box lives there too. */
(() => {
  'use strict';

  window.CardSfx = (ctx, out) => {
    // Two seconds of white noise, shared by every effect that needs it.
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const rand = (lo, hi) => lo + Math.random() * (hi - lo);

    // A struck note: quick attack, exponential decay. `to` glides the pitch.
    function tone(t, freq, vol, decay, type = 'sine', to = freq) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, t + decay);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + decay + 0.05);
    }

    // A burst of filtered noise. `attack` is the time to full volume; a `swell` then falls
    // away evenly (paper, air), anything else dies off at once (clicks, taps).
    function noise(t, dur, { type = 'bandpass', f0, f1 = f0, q = 1, vol, attack = 0.004, swell = false }) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(f0, t);
      if (f1 !== f0) filter.frequency.exponentialRampToValueAtTime(f1, t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(vol, t + attack);
      if (swell) g.gain.linearRampToValueAtTime(0.0001, t + dur);
      else g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(filter).connect(g).connect(out);
      src.start(t, rand(0, 1.5));
      src.stop(t + dur + 0.05);
    }

    // The wind outside: one looping source, made on first use, faded up and down by level.
    let windGain = null;
    function wind(t, level) {
      if (!windGain) {
        if (level <= 0) return;
        const src = ctx.createBufferSource();
        src.buffer = noiseBuf;
        src.loop = true;
        const low1 = ctx.createBiquadFilter();
        const low2 = ctx.createBiquadFilter();
        low1.type = low2.type = 'lowpass';
        low1.frequency.value = 380;
        low2.frequency.value = 520;
        low2.Q.value = 2.5;                       // a faint whistle that drifts with the gusts
        const gust = ctx.createOscillator();      // slow gusts move the tone…
        const gustDepth = ctx.createGain();
        gust.frequency.value = 0.11;
        gustDepth.gain.value = 170;
        gust.connect(gustDepth).connect(low2.frequency);
        const swellOsc = ctx.createOscillator();  // …and the loudness, out of step with it
        const swellDepth = ctx.createGain();
        const swell = ctx.createGain();
        swellOsc.frequency.value = 0.17;
        swellDepth.gain.value = 0.35;
        swell.gain.value = 0.65;
        swellOsc.connect(swellDepth).connect(swell.gain);
        windGain = ctx.createGain();
        windGain.gain.value = 0;
        src.connect(low1).connect(low2).connect(swell).connect(windGain).connect(out);
        src.start(t);
        gust.start(t);
        swellOsc.start(t);
      }
      windGain.gain.setTargetAtTime(Math.max(0, level) * 0.22, t, 0.45);
    }

    return {
      wind,

      // A page of card stock turning over.
      pageTurn(t) {
        noise(t, 0.45, { f0: 900, f1: 3200, q: 0.8, vol: 0.2, attack: 0.2, swell: true });
      },

      // One pencil stroke, as long as the stroke itself.
      scratch(t, dur) {
        const f = rand(2400, 3600);
        noise(t, Math.max(0.06, dur), { f0: f, f1: f + rand(300, 900), q: 1.3, vol: 0.12, attack: 0.02, swell: true });
      },

      // A spit from the fire: mostly thin ticks, now and then a rounder pop.
      crackle(t) {
        if (Math.random() < 0.25) noise(t, rand(0.03, 0.06), { f0: rand(500, 1100), q: 2, vol: rand(0.12, 0.26), attack: 0.002 });
        else noise(t, rand(0.01, 0.03), { type: 'highpass', f0: rand(2500, 5500), q: 0.7, vol: rand(0.07, 0.2), attack: 0.001 });
      },

      // A knuckle on a wooden door: a low thump, the panel's ring, the click of contact.
      knock(t) {
        tone(t, 190, 0.45, 0.13, 'sine', 85);
        tone(t, 410, 0.12, 0.07, 'triangle');
        noise(t, 0.035, { f0: 1500, q: 1.5, vol: 0.2, attack: 0.002 });
      },

      // The door: the latch lifts, then the cold air comes in as it swings.
      door(t) {
        noise(t, 0.03, { f0: 2200, q: 3, vol: 0.14, attack: 0.002 });
        tone(t + 0.005, 320, 0.09, 0.05, 'triangle');
        noise(t + 0.1, 1.2, { type: 'lowpass', f0: 280, f1: 720, q: 0.9, vol: 0.2, attack: 0.5, swell: true });
      },

      // Thin writing paper: the envelope slipping away, the letter falling open.
      rustle(t) {
        noise(t, 0.2, { f0: 2200, f1: 4800, q: 0.8, vol: 0.1, attack: 0.05, swell: true });
      },
      unfold(t) {
        noise(t, 0.34, { f0: 1500, f1: 4200, q: 0.7, vol: 0.13, attack: 0.09, swell: true });
        noise(t + 0.42, 0.22, { f0: 2600, f1: 3400, q: 0.9, vol: 0.06, attack: 0.05, swell: true });
      },

      // The envelope is opened.
      chime(t) {
        [1046.5, 1318.5, 1568, 2093].forEach((f, i) => tone(t + i * 0.07, f, 0.12, 0.7));
      },
    };
  };
})();
