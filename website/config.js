/* Dateify website config.
   Set API_BASE to your deployed backend URL so the forum can reach it.
   - If the backend ALSO serves this site (same origin), leave it "".
   - If the site is hosted separately (e.g. Vercel) and the backend is on
     Render, set the full backend origin here, and add that site origin to
     DATEIFY_CORS_ORIGINS on the backend so the browser is allowed to call it.
   Example:
     window.DATEIFY_API_BASE = "https://dateify-backend.onrender.com";
*/
window.DATEIFY_API_BASE = window.DATEIFY_API_BASE || "";
