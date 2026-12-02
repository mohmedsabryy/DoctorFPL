import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const customTwMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "display",
            "pitch-name",
            "pitch-name-md",
            "pitch-name-compact",
            "pitch-stat",
            "chart-axis",
            "chip-gw",
            "micro",
            "chip-name",
            "table-cell",
            "action-micro",
            "action-micro-ar",
          ],
        },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return customTwMerge(clsx(inputs));
}
