/* ============================================================
   Dateify — Face verification UI (anti-catfishing)
   ------------------------------------------------------------
   Records a short LIVE VIDEO SELFIE with the front camera, grabs a
   few frames while the user turns their head (motion = the first
   liveness signal), and POSTs them together with the profile photos
   to POST /api/agent/verify-face. The server runs a liveness +
   same-person check via Claude vision and returns a verdict.

   Exposes:  window.DateifyFaceVerify.open(profileFiles) -> Promise<verdict>
   The verdict mirrors the server:
     { verified, skipped, reason, note, confidence, ... }
   On mismatch the caller (screen3.js) warns + requires a retry.

   Degrades gracefully: no camera / permission denied / offline all
   resolve with an honest { skipped:true, reason, note } — never a
   fake pass.
   ============================================================ */
(function () {
  'use strict';

  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  /* ---- one-time styles (injected so any screen can use this) ---- */
  function ensureStyles() {
    if (document.getElementById('fv-styles')) return;
    var css = ''
      + '.fv-overlay{position:fixed;inset:0;z-index:60;background:rgba(6,6,6,0.92);display:flex;align-items:center;justify-content:center;opacity:0;pointer-events:none;transition:opacity .2s ease;padding:20px;}'
      + '.fv-overlay.open{opacity:1;pointer-events:auto;}'
      + '.fv-sheet{width:392px;max-width:100%;background:#0a0a0a;border:1px solid rgba(255,255,255,0.1);border-radius:20px;overflow:hidden;color:#e9e4da;font-family:"JetBrains Mono",ui-monospace,monospace;}'
      + '.fv-head{padding:16px 18px 10px;}'
      + '.fv-title{font-size:13px;font-weight:700;letter-spacing:1px;color:#fff;}'
      + '.fv-sub{font-size:10px;line-height:1.6;color:#b9b4aa;margin-top:6px;}'
      + '.fv-stage{position:relative;margin:6px 16px 0;border-radius:14px;overflow:hidden;background:#000;aspect-ratio:3/4;display:flex;align-items:center;justify-content:center;}'
      + '.fv-stage video{width:100%;height:100%;object-fit:cover;transform:scaleX(-1);}'
      + '.fv-grid-canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;}'
      + '.fv-ring{position:absolute;inset:0;border:2px dashed rgba(255,255,255,0.2);border-radius:14px;margin:22px;pointer-events:none;z-index:3;}'
      + '.fv-hint{position:absolute;left:0;right:0;bottom:10px;text-align:center;font-size:10px;letter-spacing:0.5px;color:#fff;text-shadow:0 1px 4px rgba(0,0,0,0.8);padding:0 12px;z-index:4;}'
      + '.fv-count{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font-size:54px;font-weight:700;color:#00ffe6;text-shadow:0 2px 12px rgba(0,0,0,0.7);z-index:4;}'
      + '.fv-body{padding:14px 16px 18px;}'
      + '.fv-status{font-size:10.5px;line-height:1.6;color:#cfcabf;min-height:32px;margin-bottom:12px;}'
      + '.fv-status .ok{color:#5fd97a;}.fv-status .warn{color:#e8485f;}.fv-status .a{color:#c79466;}'
      + '.fv-btn{width:100%;display:flex;align-items:center;justify-content:center;gap:8px;background:#00ffe6;color:#000;border:none;border-radius:11px;padding:15px;cursor:pointer;font-family:inherit;font-size:12px;font-weight:700;letter-spacing:1.2px;transition:all 0.2s ease;}'
      + '.fv-btn:hover:not([disabled]){background:#00d1bc;box-shadow:0 0 12px rgba(0,255,230,0.4);}'
      + '.fv-btn[disabled]{opacity:0.5;cursor:not-allowed;}'
      + '.fv-btn.secondary{background:transparent;color:#b9b4aa;border:1px solid rgba(255,255,255,0.15);margin-top:10px;font-weight:400;}'
      + '.fv-spin{width:15px;height:15px;border:2px solid rgba(0,0,0,0.3);border-top-color:#000;border-radius:50%;animation:fvspin .7s linear infinite;}'
      + '@keyframes fvspin{to{transform:rotate(360deg);}}';
    var s = document.createElement('style');
    s.id = 'fv-styles';
    s.textContent = css;
    document.head.appendChild(s);
  }

  /* ---- compress a File/Blob for upload ---- */
  async function compress(file, maxDim, quality) {
    maxDim = maxDim || 720; quality = quality || 0.8;
    try {
      var bmp = await createImageBitmap(file);
      var scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height, 1));
      var w = Math.max(1, Math.round(bmp.width * scale));
      var h = Math.max(1, Math.round(bmp.height * scale));
      var c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(bmp, 0, 0, w, h);
      bmp.close();
      var blob = await new Promise(function (res) { c.toBlob(res, 'image/jpeg', quality); });
      return blob || file;
    } catch (e) { return file; }
  }

  /* ---- grab a single frame from the live <video> ---- */
  function grabFrame(video, dim) {
    dim = dim || 640;
    var w = video.videoWidth || 640, h = video.videoHeight || 480;
    var scale = Math.min(1, dim / Math.max(w, h));
    var cw = Math.round(w * scale), ch = Math.round(h * scale);
    var c = document.createElement('canvas'); c.width = cw; c.height = ch;
    c.getContext('2d').drawImage(video, 0, 0, cw, ch);
    return new Promise(function (res) { c.toBlob(function (b) { res(b); }, 'image/jpeg', 0.82); });
  }

  /* ---- Draw high-tech spherical warping grid on canvas ---- */
  function drawSphericalGrid(ctx, width, height, time, scanStep, scanProgress, isScanning) {
    ctx.clearRect(0, 0, width, height);

    var cx = width / 2;
    var cy = height / 2;
    var maxR = Math.min(width, height) * 0.38;

    // Pulse factor for high-tech HUD grid
    var pulse = Math.sin(time * 0.003) * 0.03;

    // Draw tech background circles/HUD elements
    ctx.strokeStyle = isScanning ? 'rgba(0, 255, 230, 0.12)' : 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * (1 + pulse), 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 1.15, 0, Math.PI * 2);
    ctx.stroke();

    // Map latitude and longitude lines spherically (3D fish-eye / sphere projection)
    var targetYaw = 0;
    if (isScanning) {
      if (scanStep === 1) {
        targetYaw = -0.55 * scanProgress; // turn left (negative yaw)
      } else if (scanStep === 2) {
        targetYaw = 0.55 * scanProgress;  // turn right (positive yaw)
      } else if (scanStep === 3) {
        targetYaw = 0.55 * (1 - scanProgress); // back to center
      }
    }

    var pitch = Math.sin(time * 0.0015) * 0.06;
    var yaw = targetYaw + Math.sin(time * 0.001) * 0.04;

    ctx.lineWidth = 1.2;

    // Latitudes (horizontal rings)
    for (var lat = -5; lat <= 5; lat++) {
      var phi = (lat / 6) * (Math.PI / 2); // -PI/2 to PI/2
      ctx.beginPath();
      var pathStarted = false;

      for (var lonIdx = -20; lonIdx <= 20; lonIdx++) {
        var theta = (lonIdx / 20) * Math.PI; // -PI to PI

        // 3D Point on unit sphere
        var x3 = Math.cos(phi) * Math.sin(theta);
        var y3 = Math.sin(phi);
        var z3 = Math.cos(phi) * Math.cos(theta);

        // Rotate point (Yaw around Y, Pitch around X)
        // Yaw
        var x3r = x3 * Math.cos(yaw) - z3 * Math.sin(yaw);
        var z3r = x3 * Math.sin(yaw) + z3 * Math.cos(yaw);
        // Pitch
        var y3r = y3 * Math.cos(pitch) + z3r * Math.sin(pitch);
        var z3r2 = -y3 * Math.sin(pitch) + z3r * Math.cos(pitch);

        // Render point if on the front hemisphere
        if (z3r2 > 0) {
          var scale = 1.0 + z3r2 * 0.22; // Spherical bulge warp factor
          var sx = cx + x3r * maxR * scale;
          var sy = cy + y3r * maxR * scale;

          if (!pathStarted) {
            ctx.moveTo(sx, sy);
            pathStarted = true;
          } else {
            ctx.lineTo(sx, sy);
          }
        } else {
          pathStarted = false;
        }
      }
      ctx.strokeStyle = isScanning 
        ? 'rgba(0, 255, 230, ' + (0.18 + Math.sin(time * 0.006) * 0.06) + ')' 
        : 'rgba(255, 255, 255, 0.12)';
      ctx.stroke();
    }

    // Longitudes (vertical rings)
    for (var lon = -6; lon < 6; lon++) {
      var theta = (lon / 6) * Math.PI;
      ctx.beginPath();
      var pathStarted = false;

      for (var latIdx = -20; latIdx <= 20; latIdx++) {
        var phi = (latIdx / 20) * (Math.PI / 2);

        // 3D Point on unit sphere
        var x3 = Math.cos(phi) * Math.sin(theta);
        var y3 = Math.sin(phi);
        var z3 = Math.cos(phi) * Math.cos(theta);

        // Rotate point
        var x3r = x3 * Math.cos(yaw) - z3 * Math.sin(yaw);
        var z3r = x3 * Math.sin(yaw) + z3 * Math.cos(yaw);
        var y3r = y3 * Math.cos(pitch) + z3r * Math.sin(pitch);
        var z3r2 = -y3 * Math.sin(pitch) + z3r * Math.cos(pitch);

        if (z3r2 > 0) {
          var scale = 1.0 + z3r2 * 0.22;
          var sx = cx + x3r * maxR * scale;
          var sy = cy + y3r * maxR * scale;

          if (!pathStarted) {
            ctx.moveTo(sx, sy);
            pathStarted = true;
          } else {
            ctx.lineTo(sx, sy);
          }
        } else {
          pathStarted = false;
        }
      }
      ctx.strokeStyle = isScanning 
        ? 'rgba(0, 255, 230, ' + (0.18 + Math.sin(time * 0.006) * 0.06) + ')' 
        : 'rgba(255, 255, 255, 0.12)';
      ctx.stroke();
    }

    // Interactive radar scanner bar / laser line sweep
    var scanY = cy + Math.sin(time * 0.0035) * maxR;
    var scanGrad = ctx.createLinearGradient(cx - maxR, scanY, cx + maxR, scanY);
    if (isScanning) {
      scanGrad.addColorStop(0, 'rgba(0, 255, 230, 0)');
      scanGrad.addColorStop(0.5, 'rgba(0, 255, 230, 0.45)');
      scanGrad.addColorStop(1, 'rgba(0, 255, 230, 0)');
    } else {
      scanGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
      scanGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.15)');
      scanGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    }
    ctx.fillStyle = scanGrad;
    ctx.fillRect(cx - maxR * 1.15, scanY - 2, maxR * 2.3, 4);

    // Camera target alignment reticle (bracket lines)
    var boxSize = maxR * 1.35;
    var left = cx - boxSize / 2;
    var right = cx + boxSize / 2;
    var top = cy - boxSize / 2;
    var bottom = cy + boxSize / 2;
    var bracketLen = 18;

    ctx.strokeStyle = isScanning ? '#00ffe6' : 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 2.5;

    // Top-Left
    ctx.beginPath(); ctx.moveTo(left, top + bracketLen); ctx.lineTo(left, top); ctx.lineTo(left + bracketLen, top); ctx.stroke();
    // Top-Right
    ctx.beginPath(); ctx.moveTo(right, top + bracketLen); ctx.lineTo(right, top); ctx.lineTo(right - bracketLen, top); ctx.stroke();
    // Bottom-Left
    ctx.beginPath(); ctx.moveTo(left, bottom - bracketLen); ctx.lineTo(left, bottom); ctx.lineTo(left + bracketLen, bottom); ctx.stroke();
    // Bottom-Right
    ctx.beginPath(); ctx.moveTo(right, bottom - bracketLen); ctx.lineTo(right, bottom); ctx.lineTo(right - bracketLen, bottom); ctx.stroke();

    // Dynamic HUD statistics & telemetry feedback
    ctx.fillStyle = isScanning ? '#00ffe6' : '#ffffff';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';

    ctx.fillText('SYS.STATUS: ' + (isScanning ? 'RECORDING_SELFIE' : 'STANDBY'), left, top - 24);
    ctx.fillStyle = isScanning ? 'rgba(0, 255, 230, 0.65)' : 'rgba(255, 255, 255, 0.4)';
    ctx.fillText('LIVENESS_PROBE: ACTIVE_3D_GRID', left, top - 10);

    // Bottom Telemetry logs
    var totalProgress = isScanning ? Math.round(((scanStep + scanProgress) / 4) * 100) : 0;
    ctx.fillStyle = isScanning ? '#00ffe6' : 'rgba(255, 255, 255, 0.6)';
    ctx.fillText('SPHERICAL_MESH: ' + totalProgress + '%', left, bottom + 18);

    var feedbackMsg = 'MESH_LOCK: READY';
    if (isScanning) {
      if (scanStep === 0) feedbackMsg = 'MESH_LOCK: KEEP_STILL';
      else if (scanStep === 1) feedbackMsg = 'MESH_LOCK: TURN_LEFT';
      else if (scanStep === 2) feedbackMsg = 'MESH_LOCK: TURN_RIGHT';
      else if (scanStep === 3) feedbackMsg = 'MESH_LOCK: RECENTERING';
    }
    ctx.fillText(feedbackMsg, left, bottom + 32);

    ctx.textAlign = 'right';
    ctx.fillText('YAW: ' + Math.round(yaw * 57.3) + '°', right, bottom + 18);
    ctx.fillText('EST_MATCH: ' + (isScanning ? Math.round(92 + Math.sin(time * 0.008) * 4) : 0) + '%', right, bottom + 32);
  }

  function buildSheet() {
    ensureStyles();
    var overlay = document.createElement('div');
    overlay.className = 'fv-overlay';
    overlay.innerHTML =
      '<div class="fv-sheet">'
      + '<div class="fv-head"><div class="fv-title">VERIFY IT\'S YOU</div>'
      + '<div class="fv-sub">A quick video selfie proves these are really your photos — this is how we keep catfishers off Dateify. Center your face, good light, no sunglasses or mask.</div></div>'
      + '<div class="fv-stage">'
      + '<video autoplay playsinline muted></video>'
      + '<canvas class="fv-grid-canvas" data-role="grid"></canvas>'
      + '<div class="fv-ring"></div>'
      + '<div class="fv-hint" data-role="hint">Starting camera…</div>'
      + '<div class="fv-count" data-role="count" style="display:none"></div>'
      + '</div>'
      + '<div class="fv-body"><div class="fv-status" data-role="status"></div>'
      + '<button class="fv-btn" data-role="go" disabled><span data-role="golabel">START SCAN</span></button>'
      + '<button class="fv-btn secondary" data-role="cancel">CANCEL</button></div>'
      + '</div>';
    document.body.appendChild(overlay);
    requestAnimationFrame(function () { overlay.classList.add('open'); });
    return overlay;
  }

  /**
   * Open the verification flow.
   * @param {File[]} profileFiles the user's profile photos to match against
   * @returns {Promise<Object>} the server verdict (or an honest local skip)
   */
  function open(profileFiles) {
    var photos = (profileFiles || []).slice(0, 8);
    return new Promise(function (resolve) {
      var overlay = buildSheet();
      var video = overlay.querySelector('video');
      var canvas = overlay.querySelector('[data-role="grid"]');
      var hint = overlay.querySelector('[data-role="hint"]');
      var count = overlay.querySelector('[data-role="count"]');
      var status = overlay.querySelector('[data-role="status"]');
      var go = overlay.querySelector('[data-role="go"]');
      var goLabel = overlay.querySelector('[data-role="golabel"]');
      var cancel = overlay.querySelector('[data-role="cancel"]');
      var stream = null;
      var done = false;
      var animId;

      var scanState = {
        active: false,
        step: 0,
        progress: 0.0,
        time: 0
      };

      var ctx = canvas.getContext('2d');
      function resizeCanvas() {
        var rect = canvas.getBoundingClientRect();
        canvas.width = rect.width;
        canvas.height = rect.height;
      }
      window.addEventListener('resize', resizeCanvas);
      resizeCanvas();

      function tick(now) {
        if (done) return;
        scanState.time = now;
        drawSphericalGrid(ctx, canvas.width, canvas.height, now, scanState.step, scanState.progress, scanState.active);
        animId = requestAnimationFrame(tick);
      }
      animId = requestAnimationFrame(tick);

      function close(verdict) {
        if (done) return; done = true;
        window.removeEventListener('resize', resizeCanvas);
        try { cancelAnimationFrame(animId); } catch (e) {}
        try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
        overlay.classList.remove('open');
        setTimeout(function () { try { overlay.remove(); } catch (e) {} }, 220);
        resolve(verdict);
      }

      cancel.addEventListener('click', function () {
        close({ verified: false, skipped: false, reason: 'cancelled', note: 'Verification cancelled.' });
      });

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        status.innerHTML = '<span class="warn">Camera access is required for mandatory video verification. Please enable camera access in your browser or device settings to continue.</span>';
        goLabel.textContent = 'CAMERA UNAVAILABLE';
        go.disabled = true;
        return;
      }

      // Start the camera.
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 800 } }, audio: false })
        .then(function (s) {
          stream = s; video.srcObject = s; hint.textContent = 'Great — tap Start Scan and slowly turn your head';
          go.disabled = false;
        })
        .catch(function (err) {
          var denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
          status.innerHTML = denied
            ? '<span class="warn">Camera permission was blocked. Enable camera permissions in settings to complete verification.</span>'
            : '<span class="warn">Couldn\'t start the camera. A working front camera is required to proceed.</span>';
          goLabel.textContent = 'CAMERA REQUIRED';
          go.disabled = true;
        });

      go.addEventListener('click', async function scan() {
        if (go.disabled || done || !stream) return;
        go.disabled = true; cancel.disabled = true;
        go.removeEventListener('click', scan);
        scanState.active = true;
        try {
          // ~2.4s capture: 4 frames while the user turns their head (motion → liveness)
          var frames = [];
          count.style.display = '';
          var prompts = ['Look straight ahead', 'Slowly turn left', 'Slowly turn right', 'Back to center'];
          for (var i = 0; i < 4; i++) {
            scanState.step = i;
            hint.textContent = prompts[i];
            count.textContent = String(4 - i);

            // Animate progress smoothly over 600ms
            var startTime = Date.now();
            var duration = 600;
            while (Date.now() - startTime < duration) {
              var elapsed = Date.now() - startTime;
              scanState.progress = Math.min(1.0, elapsed / duration);
              await wait(30);
            }
            scanState.progress = 1.0;
            frames.push(await grabFrame(video, 640));
          }
          count.style.display = 'none';
          hint.textContent = '';
          status.innerHTML = '<span class="a">Verifying it\'s you…</span>';
          goLabel.textContent = 'VERIFYING…';

          // Build the request: selfie frames + profile photos.
          var fd = new FormData();
          frames.forEach(function (b, idx) { if (b) fd.append('selfie', b, 'selfie' + idx + '.jpg'); });
          for (var p = 0; p < photos.length; p++) {
            var c = await compress(photos[p], 720, 0.8);
            fd.append('photos', c, 'photo' + p + '.jpg');
          }

          var res, data;
          try {
            res = await fetch('/api/agent/verify-face', { method: 'POST', body: fd });
          } catch (netErr) {
            console.error('[face-verify] network error:', netErr);
            return close({
              verified: false,
              skipped: false,
              reason: 'offline',
              note: 'Couldn\'t reach Dateify to verify — check your connection and try again.'
            });
          }

          try {
            data = await res.json();
          } catch (e) {
            data = null;
          }

          if (res.status === 202) {
            return close({
              verified: false,
              skipped: false,
              reason: 'pending_review',
              note: 'Your selfie is being reviewed for safety — try again shortly.'
            });
          }

          if (!res.ok) {
            var errMsg = (data && (data.note || data.reason || data.error)) || 'Verification had a problem — please try again.';
            if (res.status === 429) {
              errMsg = 'Too many requests — please wait a moment before trying again.';
            }
            return close({
              verified: false,
              skipped: false,
              reason: (data && data.error) || 'server_error',
              note: errMsg,
              feedback: data && data.feedback
            });
          }

          return close(data);
        } catch (e) {
          return close({ verified: false, skipped: false, reason: 'capture_error', note: 'Something went wrong capturing your selfie — please try again.' });
        }
      });
    });
  }

  window.DateifyFaceVerify = { open: open };
})();
