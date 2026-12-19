// Blanket Run frontend settings. This is the ONLY file you need to edit.
//
// USE_MOCK = true  -> the app runs on built-in demo data in your browser (no backend needed).
// USE_MOCK = false -> the app calls the real AWS API at API_BASE_URL.
//
// API_BASE_URL is the ApiUrl output from `sam deploy` (no trailing slash).
window.BR_CONFIG = {
  API_BASE_URL: "https://2g9xyamwn0.execute-api.ap-south-1.amazonaws.com/prod",
  USE_MOCK: false,
};
