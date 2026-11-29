import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatMoney } from "@/lib/money";
import { CountUp } from "./CountUp";

/**
 * Regression test for a crash the Playwright suite caught: the rAF
 * callback timestamp is the frame's start time and can be EARLIER
 * than the performance.now() the effect captured as its start. The
 * unclamped progress went negative, the eased display amount went
 * negative, and formatMoney's non-negative assertion threw — taking
 * the whole page down (intermittently, whenever the frame timing
 * lined up). Progress is now clamped to [0, 1].
 */
describe("CountUp", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("never renders a negative amount when a frame timestamp predates the start time", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }));

    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    // The effect captures start = 1000; the first frame reports t = 0.
    vi.spyOn(performance, "now").mockReturnValue(1000);

    render(<CountUp value={10_000_000} format={(n) => formatMoney(n, "en")} />);

    act(() => {
      frames.shift()?.(0);
    });
    expect(screen.getByText("0 Toman")).toBeInTheDocument();

    act(() => {
      frames.shift()?.(2000);
    });
    expect(screen.getByText("10,000,000 Toman")).toBeInTheDocument();
  });
});
