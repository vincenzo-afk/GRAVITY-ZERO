/** Everything that can be said during a race. Players send numbers, never text, so nobody can be abused. */
export const SAYINGS = [
  // For players, on keys 1 to 6.
  'Eat my dust!',
  'Too slow!',
  'Is that all you have?',
  'Mind the gap!',
  'Nice try!',
  'Good race!',
  // Computer drivers, on passing someone,
  'Thanks for leaving the door open.',
  'Was that your top speed?',
  'I would wave, but I am busy winning.',
  'Nice craft. Shame about the driver.',
  'Coming through, tourist.',
  // on being passed,
  'Enjoy it while it lasts.',
  'I let you have that one.',
  'Hold that thought. I am right behind you.',
  'Beginner’s luck.',
  // when someone falls,
  'The track is up here!',
  'Gravity still works, then.',
  'Lovely view down there?',
  // and at the finish.
  'I had time for a coffee.',
  'Same time tomorrow?',
];
export const PLAYER_SAYINGS = 6;
const LINES = { passing: [6, 11], passed: [11, 15], fall: [15, 18], finish: [18, 20] } as const;
export type Moment = keyof typeof LINES;
export function line(moment: Moment, random = Math.random): number {
  const [from, to] = LINES[moment];
  return from + Math.floor(random() * (to - from));
}
