import { useEffect, type RefObject } from "react";

import {
  arrived,
  atEnd,
  follows,
  glide,
  type Glide,
} from "../domain/followEnd";

/**
 * Keeps the end of the list in view while the person is at it: whenever
 * `content` grows, as a step or what it changed comes, the window glides to
 * its end, or goes there at once when the person asks for less motion. A
 * person who scrolled up is left there until they come back to the end.
 * The document is what scrolls.
 */
export function useFollowEnd(content: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = content.current;
    const scroller = document.scrollingElement;
    if (!element || !scroller) return;
    const scroll = () => ({
      top: scroller.scrollTop,
      shown: scroller.clientHeight,
      height: scroller.scrollHeight,
    });
    const end = () => scroller.scrollHeight - scroller.clientHeight;
    let following = true;
    let from = scroller.scrollTop;
    // The glide under way, and the frame it waits for.
    let moving: Glide | null = null;
    let frame = 0;
    let then = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      moving = null;
    };
    /** Notes where the window is scrolled now: the person moved it up when
     * it is above where it was last, and then it stops following. A scroll
     * the person starts is told before the glide's next frame. */
    const look = () => {
      following = follows(following, from, scroll());
      from = scroller.scrollTop;
      if (!following) stop();
    };
    const onFrame = (now: number) => {
      // A frame late after the window was hidden moves on as one frame does.
      const seconds = Math.min(now - then, 50) / 1000;
      then = now;
      // A person who scrolled further down during the glide is not pulled
      // back up: it carries on from where they are.
      const top = Math.max(moving!.top, scroller.scrollTop);
      const next = glide({ ...moving!, top }, end(), seconds);
      if (arrived(next, end())) {
        scroller.scrollTop = end();
        moving = null;
        return;
      }
      scroller.scrollTop = next.top;
      from = scroller.scrollTop;
      moving = next;
      frame = requestAnimationFrame(onFrame);
    };
    const grown = new ResizeObserver(() => {
      if (!following || atEnd(scroll())) return;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        scroller.scrollTop = end();
        return;
      }
      // A glide under way bends toward the new end by itself.
      if (moving) return;
      moving = { top: scroller.scrollTop, speed: 0 };
      then = performance.now();
      frame = requestAnimationFrame(onFrame);
    });
    addEventListener("scroll", look, { passive: true });
    grown.observe(element);
    return () => {
      removeEventListener("scroll", look);
      grown.disconnect();
      stop();
    };
  }, [content]);
}
