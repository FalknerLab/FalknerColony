// Public app config. None of these are secrets (see docs/FRAMEWORK.md §5),
// but the colony Sheet ID must NOT go here: each browser stores it after first use.
//
// CLIENT_ID: OAuth 2.0 "Web application" client ID from the lab's Google Cloud project.
//            Authorized JavaScript origins: https://falknerlab.github.io and http://localhost:8642
// API_KEY:   Browser API key (restrict it to the Picker API and to the two origins above).
// APP_ID:    The Cloud project's number (first part of the client ID, before the dash).
//
// While any value is blank, the page asks for it and keeps it in this browser only.
export const CONFIG = {
  CLIENT_ID: '676755413134-00ttdalmvio7fkp7eprvs27dcdb3om84.apps.googleusercontent.com',
  API_KEY: 'AIzaSyDFX3OoS2x6Y_RA3YfeSSThZBaLDb6M_98',
  APP_ID: '676755413134',
};
