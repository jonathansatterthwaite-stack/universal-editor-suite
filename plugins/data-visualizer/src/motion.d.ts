/** Types for the parts of motion.js (the shared Motion kit, ported from the DV1 prototype) that the plugin entry point uses. */
export declare const Motion: {
  /** The OS asks for reduced motion. */
  prefersReduced(): boolean;
  /** The Reduced motion Preference now. */
  reduced(): boolean;
  /** Set it; null follows the OS. Listeners hear about real changes only. */
  setReduced(on: boolean | null): void;
  onReduced(f: (on: boolean) => void): () => void;
};
