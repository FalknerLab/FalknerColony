// Public app config. None of these are secrets (see docs/FRAMEWORK.md §5).
//
// CLIENT_ID: OAuth 2.0 "Web application" client ID from the lab's Google Cloud project.
//            Authorized JavaScript origins: https://falknerlab.github.io and http://localhost:8642
// API_KEY:   Optional browser API key for the Picker (restrict it to the Picker API and the two origins above).
// APP_ID:    The Cloud project's number (first part of the client ID, before the dash).
// READER_URL: Address of the photo-reading function (reader/), once it is deployed. Blank: the
//            "Add / Remove from photos" buttons stay off.
// SHEET_ID:  The colony Sheet. When set, the app always opens this Sheet. Knowing the ID grants nothing:
//            only accounts the Sheet is shared with (the lab group) can open it.
//
// While CLIENT_ID or APP_ID is blank, the page asks for it and keeps it in this browser only.
export const CONFIG = {
  CLIENT_ID: '676755413134-00ttdalmvio7fkp7eprvs27dcdb3om84.apps.googleusercontent.com',
  API_KEY: '',
  APP_ID: '676755413134',
  READER_URL: '',
  SHEET_ID: '1JMDze_7COuqIIx2l6_cFg-3n3qO-yUYnLIPX5raYn6k',
};
