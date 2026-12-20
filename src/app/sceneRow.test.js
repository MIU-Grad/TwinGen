import { describe, expect, it } from 'vitest';
import { sceneRow } from './SceneTab.js';

describe('a built-in scene row in the scene menu', () => {
  const row = (name, id = 'x', taken) => sceneRow({ id, name, type: 'Type' }, taken);

  it('shows the code as a chip, once, and leaves the id out of the name', () => {
    expect(row('PZ1 · PZ1 Topping (pizza-topping-opus)', 'pizza-topping-opus')).toEqual({ id: 'builtin:pizza-topping-opus', name: 'Topping', type: 'Type', tag: 'PZ1' });
    expect(row('EX2 · Six-Axis Arm Demo')).toMatchObject({ name: 'Six-Axis Arm Demo', tag: 'EX2' });
  });

  it('keeps a suffix that tells builds apart', () => {
    expect(row('ST2 · Frame Assembly (pilot · Opus)', 'st2-pilot-opus')).toMatchObject({ name: 'Frame Assembly (pilot · Opus)', tag: 'ST2' });
  });

  it('keeps the id of a second scene that would look the same', () => {
    const taken = new Set();
    expect(row('BP · Bearing press station (bearing-press-sonnet)', 'bearing-press-sonnet', taken).name).toBe('Bearing press station');
    expect(row('BP · Bearing Press Station (bearing-press-station-sonnet)', 'bearing-press-station-sonnet', taken).name).toBe('Bearing Press Station (bearing-press-station-sonnet)');
  });

  it('leaves a name without a code as it is', () => {
    expect(row('Lubricant Line')).toMatchObject({ name: 'Lubricant Line', tag: null });
  });
});
