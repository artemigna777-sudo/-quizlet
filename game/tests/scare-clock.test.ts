import { describe, expect, it, vi } from 'vitest';
import { ScareClock } from '../src/scare-clock';

describe('случайные скримеры', () => {
  it('отсчитывает только подходящее время и оставляет паузу после встречи', () => {
    const clock = new ScareClock(() => 0);
    const appear = vi.fn(() => true);
    clock.step(100, false, appear);
    clock.step(18, true, appear);
    expect(appear).not.toHaveBeenCalled();
    clock.step(1, true, appear);
    expect(appear).toHaveBeenCalledTimes(1);
    clock.step(75, true, appear);
    expect(appear).toHaveBeenCalledTimes(1);
    clock.step(1, true, appear);
    expect(appear).toHaveBeenCalledTimes(2);
  });

  it('откладывает повтор, если перед игроком сейчас стена', () => {
    const clock = new ScareClock(() => 0);
    const appear = vi.fn(() => false);
    clock.step(19, true, appear);
    clock.step(2, true, appear);
    expect(appear).toHaveBeenCalledTimes(1);
    clock.step(1, true, appear);
    expect(appear).toHaveBeenCalledTimes(2);
  });
});
