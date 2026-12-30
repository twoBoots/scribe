# Product Guidelines

## Brand Voice & Tone
- **Tone**: Clear, concise, practical, and developer-friendly.
- **Prose Style**: Direct and unambiguous. Focus on concrete API usage, browser constraints, and predictable behavior.

## Developer & User Experience Principles
- **Idiomatic Across Frameworks**: `useScribe` should feel native in Vue, React, and Svelte while preserving consistent conceptual states and option names across adapters.
- **Clarity over Cleverness**: Exported types, lifecycle states, and error objects should be self-explanatory and easy to debug.
- **Predictable Failure Modes**: Missing browser APIs, denied microphone permissions, or model load failures must surface typed, actionable errors without leaving orphaned audio streams or workers.
- **Privacy & Performance by Default**: Keep inference strictly on-device, clean up media tracks/workers automatically on unmount or stop, and avoid blocking the main thread.

## Documentation & Markdown Standards
- Use GitHub Flavored Markdown.
- Ensure relative links between documents are valid and clickable.
- Include copy-pasteable TypeScript examples for Vue, React, and Svelte when documenting public APIs.
