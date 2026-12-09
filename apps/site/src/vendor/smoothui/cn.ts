// Source: SmoothUI smoothui-utils/cn, github.com/educlopez/smoothui@37addd7 (MIT)
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
