import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPickGestures } from './pickGestures';

const mouse = (detail = 1) => new MouseEvent('click', { detail });

describe('Gestos de picagem', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('abre com um clique e conclui a operação com dois', () => {
    const gestures = createPickGestures();
    const activate = vi.fn();
    gestures.click('operation', mouse(), true, activate);
    vi.advanceTimersByTime(380);
    expect(activate.mock.calls).toEqual([['open']]);
    gestures.click('operation', mouse(), true, activate);
    gestures.click('operation', mouse(2), true, activate);
    vi.advanceTimersByTime(380);
    expect(activate.mock.calls).toEqual([['open'], ['record_all']]);
  });

  it('no triplo clique abre exclusivamente a confirmação, mesmo com intervalos entre cliques', () => {
    const gestures = createPickGestures();
    const activate = vi.fn();
    gestures.click('operation', mouse(), true, activate);
    vi.advanceTimersByTime(250);
    gestures.click('operation', mouse(2), true, activate);
    vi.advanceTimersByTime(250);
    expect(activate).not.toHaveBeenCalled();
    gestures.click('operation', mouse(3), true, activate);
    vi.runAllTimers();
    expect(activate.mock.calls).toEqual([['annul_all']]);
  });

  it('suporta 1, 2 e 3 toques em dispositivos móveis e abre diretamente por teclado', () => {
    const gestures = createPickGestures();
    const touch = () => new PointerEvent('click', { pointerType: 'touch', detail: 1 });
    const first = vi.fn();
    const second = vi.fn();

    gestures.click('first', touch(), true, first);
    gestures.click('second', touch(), true, second);
    gestures.click('first', touch(), true, first);
    vi.runAllTimers();
    expect(first.mock.calls).toEqual([['record_all']]);
    expect(second.mock.calls).toEqual([['open']]);

    gestures.click('first', touch(), true, first);
    gestures.click('first', touch(), true, first);
    gestures.click('first', touch(), true, first);
    expect(first.mock.calls).toEqual([['record_all'], ['annul_all']]);

    gestures.click('first', mouse(0), true, first);
    gestures.click('first', mouse(2), false, first);
    expect(first.mock.calls).toEqual([['record_all'], ['annul_all'], ['open'], ['open']]);
  });
});
