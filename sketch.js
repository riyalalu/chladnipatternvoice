// --- Configuration ---
const CANVAS_WIDTH = 1920; 
const CANVAS_HEIGHT = 1080; 
const BG_COLOR = '#3f332d'; 
const PARTICLE_COLOR = '#97dbd9';
const NUM_PARTICLES = 9000; // Increased for 1920 width

const PARTICLE_SIZE_MULTIPLIER = 5;
const L_CHLADNI_SCALE = CANVAS_WIDTH / 3;

// Chladni Variables
let stableM = 1, stableN = 1;
let particles = [];
let patternShouldForm = false;
let lastScatterTime = 0;
const SCATTER_DURATION = 500;

// Audio Input Variables
let mic, fft;
const AUDIO_THRESHOLD = 0.01; // Volume threshold to trigger pattern

// Audio Output Variables
let movementNoise;
let movementFilter;
let settleOscillators = []; 
const NUM_SETTLE_OSCILLATORS = 6;
let reverb;
let mainFilter;
let audioStarted = false;

const DB_MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10];

// UI Variables
let atmosphereSlider;
let atmosphereValue = 0;
let lastAtmosphereValue = 0;

// Recording
let recorder, recordedChunks = [];
let isRecording = false;

// Frequency Mapping for Chladni Patterns
const PITCH_M_N_PAIRS = {
  "low":  { m: 1, n: 1, freq: 60 },
  "c4": { m: 2, n: 3, freq: 261.63 },
  "d4": { m: 3, n: 2, freq: 293.66 },
  "e4": { m: 3, n: 5, freq: 329.63 },
  "f4": { m: 5, n: 3, freq: 349.23 },
  "g4": { m: 2, n: 7, freq: 392.00 },
  "a4": { m: 7, n: 2, freq: 440.00 },
  "b4": { m: 5, n: 7, freq: 493.88 },
  "c5": { m: 7, n: 5, freq: 523.25 },
  "d5": { m: 3, n: 11, freq: 587.33 },
  "e5": { m: 11, n: 3, freq: 659.25 },
  "f5": { m: 7, n: 11, freq: 698.46 },
  "g5": { m: 11, n: 7, freq: 783.99 },
  "a5": { m: 5, n: 13, freq: 880.00 },
  "b5": { m: 13, n: 5, freq: 987.77 },
  "c6": { m: 7, n: 13, freq: 1046.50 },
  "d6": { m: 13, n: 7, freq: 1174.66 },
  "e6": { m: 11, n: 13, freq: 1318.51 },
  "f6": { m: 13, n: 11, freq: 1396.91 },
  "g6": { m: 7, n: 17, freq: 1567.98 },
  "a6": { m: 17, n: 7, freq: 1760.00 },
  "b6": { m: 11, n: 17, freq: 1975.53 },
  "c7": { m: 17, n: 11, freq: 2093.00 },
  "high": { m: 13, n: 19, freq: 2200.00 }
};

function quantizeToDbMinor(frequency) {
  let midiNote = 69 + 12 * Math.log2(frequency / 440);
  let rootMidi = 61; // Db4
  let noteRelativeToRoot = midiNote - rootMidi;
  let octaveOffset = Math.floor(noteRelativeToRoot / 12);
  let noteInOctave = noteRelativeToRoot % 12;
  if (noteInOctave < 0) { noteInOctave += 12; octaveOffset -= 1; }
  
  let closestInterval = DB_MINOR_SCALE[0];
  let minDistance = Math.abs(noteInOctave - closestInterval);
  
  for (let interval of DB_MINOR_SCALE) {
    let distance = Math.abs(noteInOctave - interval);
    if (distance < minDistance) { minDistance = distance; closestInterval = interval; }
  }
  
  let quantizedMidi = rootMidi + (octaveOffset * 12) + closestInterval;
  let octaveShift = map(atmosphereValue, 0, 1, 12, -12); 
  quantizedMidi += octaveShift;
  return 440 * Math.pow(2, (quantizedMidi - 69) / 12);
}

function getPitchKey(frequency) {
  if (frequency < 150) return "low";
  if (frequency < 270) return "c4";
  if (frequency < 300) return "d4";
  if (frequency < 330) return "e4";
  if (frequency < 370) return "f4";
  if (frequency < 420) return "g4";
  if (frequency < 470) return "a4";
  if (frequency < 510) return "b4";
  if (frequency < 550) return "c5";
  if (frequency < 620) return "d5";
  if (frequency < 670) return "e5";
  if (frequency < 740) return "f5";
  if (frequency < 830) return "g5";
  if (frequency < 930) return "a5";
  if (frequency < 1020) return "b5";
  if (frequency < 1100) return "c6";
  return "high";
}

function calculateFrequencyFromMN(m, n) {
  let modeNumber = sqrt(m*m + n*n);
  let baseFreq = 70;
  let rawFreq = baseFreq * modeNumber;
  return quantizeToDbMinor(rawFreq);
}

function chladni(x, y, m_val, n_val) {
  let term1 = cos(n_val * PI * x / L_CHLADNI_SCALE) * cos(m_val * PI * y / L_CHLADNI_SCALE);
  let term2 = cos(m_val * PI * x / L_CHLADNI_SCALE) * cos(n_val * PI * y / L_CHLADNI_SCALE);
  return term1 - term2;
}

class Particle {
  constructor() {
    this.pos = createVector(random(CANVAS_WIDTH), random(CANVAS_HEIGHT));
    this.vel = createVector(0, 0);
    this.acc = createVector(0, 0);
    this.maxSpeed = 2.5;
    this.maxForce = 0.4;
    this.color = color(PARTICLE_COLOR);
    this.isSettled = false;
  }

  getChladniValue(x_coord, y_coord) {
    let scaledX = map(x_coord, 0, CANVAS_WIDTH, -L_CHLADNI_SCALE, L_CHLADNI_SCALE);
    let scaledY = map(y_coord, 0, CANVAS_HEIGHT, -L_CHLADNI_SCALE, L_CHLADNI_SCALE);
    return abs(chladni(scaledX, scaledY, stableM, stableN));
  }

  applyForce(force) { this.acc.add(force); }

  update() {
    this.vel.add(this.acc);
    this.vel.limit(this.maxSpeed);
    this.pos.add(this.vel);
    this.acc.mult(0);
    if (this.pos.x < 0) this.pos.x = CANVAS_WIDTH;
    if (this.pos.x > CANVAS_WIDTH) this.pos.x = 0;
    if (this.pos.y < 0) this.pos.y = CANVAS_HEIGHT;
    if (this.pos.y > CANVAS_HEIGHT) this.pos.y = 0;
  }

  behave(formingPattern) {
    if (millis() < lastScatterTime + SCATTER_DURATION) {
      this.applyForce(p5.Vector.random2D().mult(0.5));
      this.vel.mult(0.9);
      this.update();
      this.isSettled = false;
      return;
    }
    if (formingPattern) {
      let chladniVal = this.getChladniValue(this.pos.x, this.pos.y);
      let tolerance = 0.03;
      let checkDistance = 2;

      if (chladniVal < tolerance) {
        this.vel.mult(0.8);
        this.acc.mult(0);
        this.isSettled = true;
      } else {
        let steerForce = createVector(0, 0);
        let rightVal = this.getChladniValue(this.pos.x + checkDistance, this.pos.y);
        let leftVal = this.getChladniValue(this.pos.x - checkDistance, this.pos.y);
        let downVal = this.getChladniValue(this.pos.x, this.pos.y + checkDistance);
        let upVal = this.getChladniValue(this.pos.x, this.pos.y - checkDistance);
        
        if (rightVal < chladniVal) steerForce.x += 1; else if (rightVal > chladniVal) steerForce.x -= 1;
        if (leftVal < chladniVal) steerForce.x -= 1; else if (leftVal > chladniVal) steerForce.x += 1;
        if (downVal < chladniVal) steerForce.y += 1; else if (downVal > chladniVal) steerForce.y -= 1;
        if (upVal < chladniVal) steerForce.y -= 1; else if (upVal > chladniVal) steerForce.y += 1;
        
        if (steerForce.mag() > 0) {
          steerForce.normalize().mult(this.maxForce);
          this.applyForce(steerForce);
        } else {
          this.applyForce(p5.Vector.random2D().mult(0.01));
        }
        this.vel.mult(0.98);
        this.isSettled = false;
      }
    } else {
      this.applyForce(p5.Vector.random2D().mult(0.1));
      this.vel.mult(0.95);
      this.isSettled = false;
    }
    this.update();
  }

  display() {
    fill(this.color);
    noStroke();
    rect(this.pos.x, this.pos.y, PARTICLE_SIZE_MULTIPLIER, PARTICLE_SIZE_MULTIPLIER);
  }
}

function setup() {
  pixelDensity(1);
  let cnv = createCanvas(CANVAS_WIDTH, CANVAS_HEIGHT);
  cnv.parent('canvas-target');
  
  background(BG_COLOR);
  rectMode(CENTER);

  // AUDIO INPUT SETUP
  mic = new p5.AudioIn();
  mic.start();
  fft = new p5.FFT(0.8, 1024);
  fft.setInput(mic);

  // AUDIO OUTPUT SETUP
  movementNoise = new p5.Noise('white');
  movementNoise.amp(0);
  movementNoise.start();

  movementFilter = new p5.Filter('lowpass');
  movementNoise.disconnect();
  movementNoise.connect(movementFilter);
  movementFilter.res(1.5);

  mainFilter = new p5.Filter('lowpass');
  mainFilter.freq(5000);
  mainFilter.res(2);

  for (let i = 0; i < NUM_SETTLE_OSCILLATORS; i++) {
    let osc = new p5.Oscillator('sawtooth');
    osc.amp(0); 
    osc.start();
    osc.disconnect();
    osc.connect(mainFilter);
    settleOscillators.push(osc);
  }

  reverb = new p5.Reverb();
  reverb.drywet(0.3);
  reverb.set(4, 2);

  movementFilter.disconnect();
  movementFilter.connect(reverb);
  mainFilter.disconnect();
  mainFilter.connect(reverb);
  reverb.connect(p5.soundOut);

  for (let i = 0; i < NUM_PARTICLES; i++) particles.push(new Particle());

  // UI Setup
  let controlsDiv = select('#ui-controls');
  if(!controlsDiv) controlsDiv = createDiv();

  const recordBtn = createButton('RECORD (60FPS)');
  recordBtn.parent(controlsDiv);
  recordBtn.mousePressed(toggleRecording);

  let sliderDiv = createDiv();
  sliderDiv.parent(controlsDiv);
  sliderDiv.style('display', 'flex');
  sliderDiv.style('align-items', 'center');
  sliderDiv.style('gap', '10px');
  
  let sliderLabel = createSpan('ATMOSPHERE:');
  sliderLabel.parent(sliderDiv);
  sliderLabel.style('font-weight', 'bold');
  
  atmosphereSlider = createSlider(0, 100, 0, 1);
  atmosphereSlider.parent(sliderDiv);
  atmosphereSlider.input(() => {
    atmosphereValue = atmosphereSlider.value() / 100;
    if (abs(atmosphereValue - lastAtmosphereValue) > 0.05) {
      let reverbAmount = map(atmosphereValue, 0, 1, 0.2, 0.7);
      reverb.drywet(reverbAmount);
      lastAtmosphereValue = atmosphereValue;
    }
  });
}

function mousePressed() {
  // Initialize audio context on first click
  if (!audioStarted) {
    userStartAudio();
    audioStarted = true;
  }
}

function draw() {
  background(BG_COLOR + 'A0');
  
  analyzeAudioInput();

  let numSettledParticles = 0;
  let numMovingParticles = 0;

  for (let p of particles) {
    p.behave(patternShouldForm);
    p.display();
    if (p.isSettled) numSettledParticles++;
    else numMovingParticles++;
  }

  updateAudioOutput(numSettledParticles, numMovingParticles);

  let infoDiv = select('#info-display');
  if(infoDiv) {
    let vol = mic.getLevel().toFixed(3);
    if (patternShouldForm) {
      infoDiv.html(`LISTENING | FREQ MAP: (${stableM}, ${stableN}) | VOL: ${vol}`);
    } else {
      infoDiv.html(`SILENCE | SCATTERING | VOL: ${vol}`);
    }
  }
}

function analyzeAudioInput() {
  let rms = mic.getLevel();
  
  // Only form patterns if volume is loud enough
  if (rms > AUDIO_THRESHOLD) {
    patternShouldForm = true;
    
    // Analyze frequency
    let spectrum = fft.analyze();
    let centroid = fft.getCentroid();
    
    // Map the centroid pitch to specific Chladni modes
    let pitchKey = getPitchKey(centroid);
    if (PITCH_M_N_PAIRS[pitchKey]) {
      let target = PITCH_M_N_PAIRS[pitchKey];
      // Snap to the new pattern
      stableM = target.m;
      stableN = target.n;
    }
  } else {
    patternShouldForm = false;
    // Optional: Reset to (1,1) or keep last shape
    // stableM = 1; stableN = 1;
  }

  if (millis() < lastScatterTime + SCATTER_DURATION) {
    patternShouldForm = false;
  }
}

function updateAudioOutput(numSettledParticles, numMovingParticles) {
  // Movement Noise (Swish sound)
  let movementAmp = map(numMovingParticles, 0, NUM_PARTICLES, 0.0, 0.08); 
  movementNoise.amp(movementAmp, 0.1); 
  let movementFilterFreq = map(numMovingParticles, 0, NUM_PARTICLES, 200, 1500);
  movementFilter.freq(movementFilterFreq);

  // Main Tone Control (Singing)
  let filterFreq = map(atmosphereValue, 0, 1, 8000, 800);
  mainFilter.freq(filterFreq, 0.2);

  let baseFreq = calculateFrequencyFromMN(stableM, stableN);
  let overallSettleAmp = map(numSettledParticles, 0, NUM_PARTICLES, 0, 0.35); 
  let detuneAmount = map(atmosphereValue, 0, 1, 1.002, 1.015);
  
  const padIntervals = [1.0, detuneAmount, 1.25, 1.5, 1.5 * detuneAmount, 2.0];

  for (let i = 0; i < NUM_SETTLE_OSCILLATORS; i++) {
    let osc = settleOscillators[i];
    let intervalMultiplier = padIntervals[i];
    let oscFreq = baseFreq * intervalMultiplier;
    oscFreq = quantizeToDbMinor(oscFreq);
    let oscAmp = overallSettleAmp / (i === 0 ? 1 : 2.5);
    oscAmp = constrain(oscAmp, 0, 0.3);
    
    osc.freq(oscFreq, 0.1);
    osc.amp(oscAmp, 0.1);
  }
}

function toggleRecording() {
  if (!isRecording) startRecording();
  else stopRecording();
}

function startRecording() {
  let stream = document.querySelector('canvas').captureStream(60); 
  recorder = new MediaRecorder(stream, {
    mimeType: 'video/webm; codecs=vp9', 
    videoBitsPerSecond: 12_000_000
  });
  recorder.ondataavailable = e => recordedChunks.push(e.data);
  recorder.onstop = saveRecording;
  recorder.start();
  isRecording = true;
  console.log("Video recording started...");
}

function stopRecording() {
  recorder.stop();
  isRecording = false;
  console.log("Video recording stopped.");
}

function saveRecording() {
  let blob = new Blob(recordedChunks, { type: 'video/webm' });
  let url = URL.createObjectURL(blob);
  let a = document.createElement('a');
  a.href = url;
  a.download = 'chladni_audio_reactive_' + Date.now() + '.webm'; 
  a.click();
  URL.revokeObjectURL(url);
  recordedChunks = [];
}

function keyPressed() {
  if (key === 'S' || key === 's') {
    stableM = 1;
    stableN = 1;
    patternShouldForm = false;
    lastScatterTime = millis();
  }
}