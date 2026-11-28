import { describe, expect, test } from 'bun:test';
import { getPushToMuteTransition } from '../hooks/use-voice-hotkeys';

describe('getPushToMuteTransition', () => {
  test('mutes unmuted mic on down and unmutes on up', () => {
    const down = getPushToMuteTransition('down', false, false);

    expect(down).toEqual({
      mutedByPushToMute: true,
      wantMicMuted: true
    });

    const up = getPushToMuteTransition('up', true, down.mutedByPushToMute);

    expect(up).toEqual({
      mutedByPushToMute: false,
      wantMicMuted: false
    });
  });

  test('preserves manual mute when mic is already muted before down', () => {
    const down = getPushToMuteTransition('down', true, false);

    expect(down).toEqual({
      mutedByPushToMute: false
    });

    const up = getPushToMuteTransition('up', true, down.mutedByPushToMute);

    expect(up).toEqual({
      mutedByPushToMute: false
    });
  });

  test('does not unmute on up if mutedByPushToMute was cleared by manual toggle or PTT', () => {
    const down = getPushToMuteTransition('down', false, false);

    expect(down.mutedByPushToMute).toBe(true);

    // Simulates toggleMic / PTT activation clearing mutedByPushToMute before key release
    const clearedByToggleOrPtt = false;
    const up = getPushToMuteTransition('up', true, clearedByToggleOrPtt);

    expect(up).toEqual({
      mutedByPushToMute: false
    });
  });
});
