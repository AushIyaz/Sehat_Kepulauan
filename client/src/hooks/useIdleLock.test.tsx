import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLIENT_IDLE_LOCK_MINUTES } from "@sehatkepulauan/shared";
import { useIdleLock } from "./useIdleLock";

function Harness({
  enabled = true,
  onLock,
  timeoutMs,
}: {
  enabled?: boolean;
  onLock: () => void;
  timeoutMs?: number;
}) {
  useIdleLock({
    enabled,
    onLock,
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
  });
  return <div>layar aktif</div>;
}

const IDLE_MS = CLIENT_IDLE_LOCK_MINUTES * 60 * 1000;

describe("useIdleLock (ADR-001)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("default shared 15 menit: mengunci tepat setelah idle habis", () => {
    const onLock = vi.fn();
    render(<Harness onLock={onLock} />);

    act(() => vi.advanceTimersByTime(IDLE_MS - 1));
    expect(onLock).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it("aktivitas pengguna mereset timer", () => {
    const onLock = vi.fn();
    render(<Harness onLock={onLock} />);

    act(() => vi.advanceTimersByTime(IDLE_MS - 60_000));
    fireEvent.keyDown(window);
    act(() => vi.advanceTimersByTime(IDLE_MS - 60_000));
    expect(onLock).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(60_000));
    expect(onLock).toHaveBeenCalledTimes(1);
  });

  it("tidak memasang timer saat disabled (mis. sudah terkunci)", () => {
    const onLock = vi.fn();
    render(<Harness enabled={false} onLock={onLock} />);
    act(() => vi.advanceTimersByTime(IDLE_MS * 2));
    expect(onLock).not.toHaveBeenCalled();
  });
});
