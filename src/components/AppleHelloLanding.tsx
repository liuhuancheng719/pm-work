"use client";

import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import styles from "./AppleHelloLanding.module.css";

interface AppleHelloLandingProps {
  onEnter: () => void;
}

const HELLO_PATH = `M 33.5 152.5
  C 78.0 129.0 118.3 85.5 118.8 53.7
  C 122.4 28.3 96.5 26.5 90.5 51.0
  C 89.0 66.1 81.0 131.2 77.7 154.6
  C 74.0 162.2 80.2 162.2 78.0 155.2
  C 75.8 146.0 82.0 123.0 88.0 109.7
  C 100.5 89.0 124.0 88.5 125.5 115.0
  C 122.0 138.8 116.0 157.5 143.5 154.8
  C 170.7 154.5 202.0 127.5 198.2 106.3
  C 195.5 88.7 165.9 89.0 161.0 119.6
  C 159.5 141.9 173.5 153.0 194.7 155.5
  C 230.3 156.0 274.8 93.5 272.7 47.0
  C 271.0 31.2 255.0 29.0 243.5 52.0
  C 227.0 103.6 229.5 164.2 263.1 156.5
  C 298.4 151.8 332.6 89.2 335.0 53.0
  C 337.0 29.4 315.0 29.0 306.9 52.0
  C 290.0 103.5 291.0 154.2 321.5 154.8
  C 344.4 156.8 352.4 136.0 360.5 122.7
  C 363.9 81.7 412.0 85.0 408.7 121.3
  C 410.8 159.8 360.6 171.3 358.9 129.0
  C 358.6 101.7 383.4 86.6 397.3 99.5
  C 419.8 108.5 426.0 101.0 441.0 86.0`;

/**
 * 1:1 Apple Keynote cursive "hello" landing screen with replay and workbench entry actions.
 */
export function AppleHelloLanding({ onEnter }: AppleHelloLandingProps) {
  const filterId = `keynoteBloom_${useId().replace(/:/g, "_")}`;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const pathRef = useRef<SVGPathElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [actionsVisible, setActionsVisible] = useState(false);

  const play = useCallback(() => {
    const wrap = wrapRef.current;
    const pathEl = pathRef.current;
    if (!wrap || !pathEl) return;

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const totalLength = Math.ceil(pathEl.getTotalLength()) + 2;
    wrap.style.setProperty("--path-len", String(totalLength));
    pathEl.style.strokeDasharray = String(totalLength);
    pathEl.style.strokeDashoffset = String(totalLength);

    setActionsVisible(false);
    wrap.classList.remove(styles.playing);

    // Force style flush so CSS animations cleanly restart from frame 0
    void wrap.offsetWidth;

    wrap.classList.add(styles.playing);
    timerRef.current = window.setTimeout(() => {
      setActionsVisible(true);
    }, 2050);
  }, []);

  useEffect(() => {
    play();
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [play]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.key === "r" || e.key === "R") {
        e.preventDefault();
        play();
      } else if (e.key === "Enter") {
        e.preventDefault();
        onEnter();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [play, onEnter]);

  return (
    <div className={styles.root}>
      <main
        className={styles.stage}
        onClick={play}
        title="点击或按空格键重播，按 Enter 进入工作台"
      >
        <div ref={wrapRef} className={styles.helloWrap}>
          <svg
            className={styles.helloSvg}
            viewBox="0 0 470 190"
            xmlns="http://www.w3.org/2000/svg"
            aria-label="hello"
          >
            <defs>
              <filter
                id={filterId}
                filterUnits="userSpaceOnUse"
                x="0"
                y="0"
                width="470"
                height="190"
              >
                <feMorphology
                  in="SourceAlpha"
                  operator="dilate"
                  radius="0.6"
                  result="expanded"
                />
                <feGaussianBlur
                  in="expanded"
                  stdDeviation="1.5"
                  result="blurred"
                />
                <feFlood
                  floodColor="#e63b7a"
                  floodOpacity="0.72"
                  result="rose"
                />
                <feComposite
                  in="rose"
                  in2="blurred"
                  operator="in"
                  result="halo"
                />
                <feMerge>
                  <feMergeNode in="halo" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Exact continuous single-stroke Apple cursive "hello" vector path */}
            <path
              ref={pathRef}
              className={styles.strokeDraw}
              style={{ filter: `url(#${filterId})` }}
              d={HELLO_PATH}
            />
          </svg>
        </div>
      </main>

      <div
        className={`${styles.actions} ${actionsVisible ? styles.actionsVisible : ""}`}
      >
        <button
          type="button"
          className={styles.enterBtn}
          onClick={(e) => {
            e.stopPropagation();
            onEnter();
          }}
        >
          进入工作台
        </button>
        <button
          type="button"
          className={styles.replayBtn}
          onClick={(e) => {
            e.stopPropagation();
            play();
          }}
        >
          重播
        </button>
      </div>
    </div>
  );
}
