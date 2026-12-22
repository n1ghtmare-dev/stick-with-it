/** Loading watchdog defined by the inline script in index.html. */
interface Window { boot?: { log(stage: string): void; done(): void; fail(why: string): void } }
