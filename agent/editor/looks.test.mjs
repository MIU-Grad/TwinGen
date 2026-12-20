import { describe, expect, it } from 'vitest';
import { COLOURS, readLooks } from './looks.mjs';

describe('a request about looks, read by plain rules (Mock, D52)', () => {
  it('takes the colour asked for, not the one it was', () => {
    expect(readLooks('make it red instead of green coloured')).toMatchObject({ colour: COLOURS.red, colourName: 'red', words: 'red' });
    expect(readLooks('change the colour from purple to pink')).toMatchObject({ colour: COLOURS.pink });
    expect(readLooks('paint it dark blue')).toMatchObject({ colour: COLOURS['dark blue'] });
    expect(readLooks('use #ff8800')).toMatchObject({ colour: 0xff8800, words: 'the colour #ff8800' });
  });

  it('reads shades, finishes, hiding and several at once', () => {
    expect(readLooks('darker and matte')).toMatchObject({ shade: -0.15, finish: { roughness: 0.9 }, words: 'darker and matte' });
    expect(readLooks('paint it orange and make it shiny')).toMatchObject({ colour: COLOURS.orange, finish: { metalness: 0.8 }, words: 'orange and shiny' });
    expect(readLooks('hide it')).toMatchObject({ hide: true });
  });

  it('reads sizes: a share, a length, a multiple or a plain word', () => {
    expect(readLooks('make it 20% bigger').scale).toEqual([1.2, 1.2, 1.2]);
    expect(readLooks('half as tall').scale).toEqual([1, 0.5, 1]);
    expect(readLooks('make it 15 cm taller', [0.5, 0.8, 0.3]).scale).toEqual([1, 1.188, 1]);
    expect(readLooks('a bit wider').scale).toEqual([1.1, 1, 1.1]);
    expect(readLooks('smaller').scale).toEqual([0.75, 0.75, 0.75]);
  });

  it('finds nothing in a request that is not about looks', () => {
    expect(readLooks('make it faster')).toBeNull();
    expect(readLooks('turn the gripper into a suction cup')).toBeNull();
  });
});
