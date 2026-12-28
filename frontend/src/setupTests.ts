import '@testing-library/jest-dom/vitest';

// Testing Library only advances fake timers during waitFor when it finds Jest.
vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime.bind(vi) });
