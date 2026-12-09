{
  "manifest_version": 3,
  "name": "Amazon Barcode Checker Bridge",
  "version": "1.0.1",
  "description": "100% invisible zero-tab Seller Central FBA barcode detector bridge.",
  "permissions": ["storage", "alarms"],
  "host_permissions": [
    "https://sellercentral.amazon.com/*"
  ],
  "background": {
    "service_worker": "background.js"
  },
  "action": {
    "default_popup": "popup.html",
    "default_title": "Amazon Barcode Checker"
  },
  "externally_connectable": {
    "matches": [
      "http://localhost:*/*",
      "http://127.0.0.1:*/*",
      "https://YOUR_USERNAME.github.io/*"
    ]
  }
}
