import { useId } from "react";
import { fantasyAssets } from "../brand/fantasy-assets";
import styles from "./locker-room.module.css";

export function ChatWallpaper() {
  const pattern = useId();
  const logo = fantasyAssets.compact;
  return (
    <svg className={styles.wallpaper} aria-hidden="true" focusable="false">
      <defs>
        <pattern
          id={pattern}
          width="174"
          height="76"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-14)"
        >
          <image href={logo} x="4" y="13" width="65" height="11" />
          <svg
            x="105"
            y="47"
            width="24"
            height="18"
            viewBox="0 0 80 63"
            overflow="hidden"
          >
            <image href={logo} width="400" height="63" />
          </svg>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${pattern})`} />
    </svg>
  );
}
