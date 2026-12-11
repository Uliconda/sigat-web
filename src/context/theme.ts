import { createContext } from "react";

export type Tema = "light" | "dark";

export interface ThemeContextValue {
  theme: Tema;
  toggleTheme: () => void;
}

export const ThemeContext = createContext<ThemeContextValue>({ theme: "light", toggleTheme: () => {} });
