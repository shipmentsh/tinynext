/** Whether any client component is sent JSX, a function or an object with one in it. */
export declare const SLOTS: boolean;
export declare const ACTIONS: boolean;
/** Whether any is sent a Date, a Map, a Set or a promise. */
export declare const TYPES: boolean;
/** Whether the page's script fetches a client component, or one starts when it's used or seen. */
export declare const LAZY: boolean;
/** Whether a client component may call useId. */
export declare const IDS: boolean;
/** Whether an error.tsx is a client component, which shows when one fails in the browser. */
export declare const CATCH: boolean;
/** Whether a client component gives a link onNavigate. */
export declare const NAVIGATE: boolean;
/** Whether any page has a form field whose value could change before hydration. */
export declare const FIELDS: boolean;
/** Whether any page has a button with `commandfor`. */
export declare const COMMANDS: boolean;
/** Whether any client component exports `hydrate = "visible"`. */
export declare const VISIBLE: boolean;
/** Whether any client component can defer hydration past initial load. */
export declare const WAITS: boolean;
/** Whether it's the dev server, where every client component starts with the page. */
export declare const DEV: boolean;
