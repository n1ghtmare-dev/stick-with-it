/** Loading watchdog defined by the inline script in index.html. */
interface Window { boot?: { log(stage: string): void; done(): void; alive(): void; fail(why: string, text?: string): void; retry?: () => void } }
