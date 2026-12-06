import { createContext, useContext } from 'react';

/** Retained tab sessions stay in memory; hidden sessions cannot take focus. */
export const SessionVisibility = createContext(true);
/** The native fold lifecycle pauses all retained page decorations immediately. */
export const PanelExpanded = createContext(true);
export const useSessionVisible = () => useContext(SessionVisibility);
