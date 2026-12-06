# Murlidhar Live Ticker Android App

This Android app is a lightweight WebView wrapper for the existing Murlidhar Live Ticker client portal. It opens the existing Client Login page and keeps the current Cloudflare Worker and GitHub Pages backend unchanged.

## Build APK

A GitHub Actions workflow builds an installable debug APK whenever files under `android/` change, and can also be started manually from the Actions tab.

Artifact name: `Murlidhar-Live-Ticker-APK`

The generated APK is a debug-signed APK for direct installation/testing. A separate release signing key is required before publishing on Google Play.
