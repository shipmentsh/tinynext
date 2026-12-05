/** Whether any client component is sent JSX, a function or an object with one in it. */
export declare const SLOTS: boolean;
export declare const ACTIONS: boolean;
/** Whether any is sent a Date, a Map, a Set or a promise. */
export declare const TYPES: boolean;
/** Whether the page's script fetches a client component. */
export declare const LAZY: boolean;
/** Whether a client component may call useId. */
export declare const IDS: boolean;
/** Whether an error.tsx is a client component, which shows when one fails in the browser. */
export declare const CATCH: boolean;
/** Whether a client component gives a link onNavigate. */
export declare const NAVIGATE: boolean;
/** Whether it's the dev server, where every client component starts with the page. */
export declare const DEV: boolean;
