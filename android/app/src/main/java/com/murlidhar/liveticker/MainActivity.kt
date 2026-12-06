package com.murlidhar.liveticker

import android.annotation.SuppressLint
import android.os.Bundle
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.graphics.Color
import android.app.Activity

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private val appUrl = "https://mukeshthakor.github.io/Murlidhar-Live-Ticker/login.html"
    private val appHost = "mukeshthakor.github.io"

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.rgb(8, 19, 33)
        window.navigationBarColor = Color.rgb(8, 19, 33)
        window.decorView.systemUiVisibility = 0

        webView = WebView(this)
        webView.setBackgroundColor(Color.rgb(8, 19, 33))
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.databaseEnabled = true
        webView.settings.loadsImagesAutomatically = true
        webView.settings.javaScriptCanOpenWindowsAutomatically = true
        webView.settings.setSupportMultipleWindows(false)
        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                return uri.scheme != "https" || (uri.host != appHost && uri.host != "still-mountain-eabafalling-sky-16a1-murlidhar-live-score.vcosardarpura.workers.dev")
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                // The client portal uses window.open() for Open Ticker.
                // Keep that navigation inside the app's WebView.
                view.evaluateJavascript(
                    "(function(){window.open=function(u){if(u){window.location.href=u;}return window;};})();",
                    null
                )
            }
        }
        setContentView(webView)

        if (savedInstanceState == null) {
            webView.loadUrl(appUrl)
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }
}
