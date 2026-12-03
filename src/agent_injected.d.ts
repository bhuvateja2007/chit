declare global {
  interface Window {
    __PLAYGROUND_DEBUG__?: (show: boolean) => void;
    canHandleBackKey?: boolean;
  }
}

export {};
