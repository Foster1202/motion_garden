const harmony = [
  ['E2', 'B2', 'E3 G#3 B3 F#4'], ['C#3', 'G#2', 'C#3 E3 G#3 B3'],
  ['A2', 'E3', 'C#3 E3 A3 B3'], ['B2', 'F#3', 'D#3 F#3 A3 C#4'],
  ['E2', 'B2', 'G#3 B3 E4 F#4'], ['G#2', 'D#3', 'B3 D#4 F#4 G#4'],
  ['A2', 'E3', 'C#4 E4 G#4 B4'], ['B2', 'F#3', 'A3 B3 E4 F#4'],
  ['C#3', 'G#2', 'E3 G#3 B3 E4'], ['A2', 'E3', 'C#4 E4 G#4 B4'],
  ['E2', 'B2', 'B3 E4 F#4 G#4'], ['G#2', 'D#3', 'B3 D#4 F#4 B4'],
  ['A2', 'E3', 'C#4 E4 G#4 B4'], ['F#2', 'C#3', 'A3 C#4 E4 G#4'],
  ['B2', 'F#3', 'A3 B3 E4 F#4'], ['E2', 'B2', 'G#3 B3 E4 F#4'],
];

const melody = [
  [[0.5,'B4',1], [1.5,'E5',0.9], [2.5,'G#5',1.35]],
  [[0.5,'F#5',0.5], [1,'E5',1.2], [2.5,'B4',1.2]],
  [[0,'C#5',1.55], [2,'E5',0.7], [3,'G#5',0.8]],
  [[0,'F#5',1.6], [2,'D#5',1.5]],
  [[0.75,'B4',0.65], [1.5,'E5',1], [2.5,'G#5',1], [3.5,'B5',0.37]],
  [[0,'A#5',0.65], [1,'G#5',1.25], [2.5,'F#5',0.7], [3.5,'D#5',0.45]],
  [[0,'E5',1.2], [1.5,'C#5',0.75], [2.5,'B4',1.3]],
  [[0,'F#5',1.5], [2,'E5',1], [3.5,'G#5',0.42]],
  [[0,'B5',1.4], [1.5,'G#5',0.7], [2.5,'E5',1.35]],
  [[0.5,'C#5',0.7], [1.5,'E5',0.65], [2.5,'B5',1.35]],
  [[0,'G#5',1.7], [2,'F#5',0.65], [3,'E5',0.9]],
  [[0,'D#5',2.2], [3,'B4',0.65]],
  [[0.5,'C#5',0.85], [1.5,'E5',1.1], [3,'G#5',0.75]],
  [[0,'A5',1.65], [2,'G#5',0.55], [3,'E5',0.8]],
  [[0,'F#5',1.15], [1.5,'D#5',0.8], [2.5,'B4',0.75], [3.5,'D#5',0.4]],
  [[0,'E5',2.65], [3,'B4',0.8]],
];

export function starlitBase(note) {
  harmony.forEach(([root, fifth, voicing], bar) => {
    const beat = 4 * bar;
    const chord = voicing.split(' ');
    note('piano', root, beat, 2.7, 0.49, -0.25);
    note('piano', fifth, beat + 2, 1.65, 0.32, -0.21);
    const arpeggio = bar % 4 === 3 ? [1, 2, 0] : [0, 2, 1];
    arpeggio.forEach((pitch, i) => note('piano', chord[pitch], beat + i * 0.85 + 0.12, 2.1, 0.25 + i * 0.025, -0.16));
    chord.slice(0, 3).forEach((pitch, i) => note('pad', pitch, beat + i * 0.025, 3.72, 0.25, (i - 1) * 0.44));
    melody[bar].forEach(([at, pitch, duration], i) => {
      note('piano', pitch, beat + at, duration, (i === 0 ? 0.67 : 0.54) - (bar === 15 ? 0.08 : 0), 0.13);
    });
  });
}

export function starlitSteps(note) {
  harmony.forEach(([root, fifth, voicing], bar) => {
    const beat = bar * 4;
    const chord = voicing.split(' ');
    note('bass', root, beat, 0.85, 0.32);
    note('bass', fifth, beat + 2.5, 0.65, 0.23);
    note('brush', 47, beat + 1, 0.3, 0.23, -0.43);
    note('brush', 49, beat + 3, 0.3, 0.21, 0.25);
    const notes = bar % 4 === 3 ? [[0.75, 1], [2.25, 0], [3.5, 2]] : [[0.5, 0], [1.75, 2], [2.5, 1], [3.25, 3]];
    notes.forEach(([at, pitch], i) => note('wood', chord[pitch], beat + at, 0.56, 0.43 - 0.04 * i, 0.31));
  });
}

export function starlitBrook(note) {
  harmony.forEach(([, , voicing], bar) => {
    const beat = bar * 4;
    const chord = voicing.split(' ');
    [0, 2, 3, 1, 2].forEach((pitch, i) => {
      note('harp', chord[pitch], beat + [0, 0.75, 1.25, 2.5, 3.25][i], 1.45, 0.37 - 0.025 * i, -0.39);
    });
  });
}

export function starlitHome(note) {
  harmony.forEach(([, , voicing], bar) => {
    const beat = bar * 4;
    const chord = voicing.split(' ');
    chord.slice(1).forEach((pitch, i) => note('pad', pitch, beat + i * 0.07, 3.82, 0.37, (i - 1) * 0.63));
    if (bar % 4 === 1 || bar % 4 === 3) {
      const lastPitch = melody[bar].at(-1)[1];
      note('bell', lastPitch, beat + 3.5, 1.2, 0.27, 0.55);
    }
  });
}

export function lantern(note) {
  note('bell', 'B5', 0, 0.9, 0.46, -0.17);
  note('bell', 'E6', 0.28, 1.0, 0.35, 0.26);
  note('harp', 'B4', 0.04, 1.2, 0.32, 0.07);
}

export function bridge(note) {
  note('wood', 'E5', 0, 0.4, 0.51, 0.12);
  note('harp', 'B4', 0.22, 0.9, 0.46, -0.27);
  note('wood', 'B5', 0.49, 1, 0.35, 0.26);
}

export function arrival(note) {
  const chords = ['A2 E3 C#4 G#4', 'B2 F#3 A3 D#4', 'E2 B2 G#3 E4'];
  chords.forEach((chord, index) => chord.split(' ').forEach((pitch, i) => {
    note('piano', pitch, [0.6, 2.3, 4][index] + i * 0.065, [1.6, 1.57, 3.4][index], 0.45 - i * 0.05, -0.18);
    if (index === 2 && i > 0) note('pad', pitch, 4 + i * 0.08, 2.9, 0.34, (i - 2) * 0.48);
  }));
  [['B4',0.6,0.8], ['C#5',1.45,0.55], ['E5',2.05,0.86], ['F#5',3.05,0.87],
    ['G#5',4,1], ['E5',5.15,1.75]].forEach(([pitch, beat, duration], index) => {
    note('piano', pitch, beat, duration, index < 5 ? 0.64 : 0.45, 0.14);
  });
  note('harp', 'B4', 4.86, 2.1, 0.43, -0.36);
  note('bell', 'E6', 5.15, 2, 0.29, 0.43);
}
