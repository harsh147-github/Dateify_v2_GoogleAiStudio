# Session log template

Copy this block to the top of `DEVELOPMENT_LOG.md` when starting a new work session.

```markdown
## YYYY-MM-DD HH:MM–HH:MM IST — [Short title]

| Time | Event |
|------|-------|
| HH:MM | Started — [goal] |
| HH:MM | [change / commit / deploy] |
| HH:MM | Finished — [outcome] |

**User feedback:** (if any)  
**Files touched:** `path/a`, `path/b`  
**Git:** `hash` — message  
**Build:** (if APK) `npm run android:apk:hosted` → see BUILD_LOG.md  
```

Auto-build entries append to `BUILD_LOG.md` when you run `npm run android:build` or `android:apk:hosted`.
