# Demo and testing guide

## Walk through a journey

1. [Start Haven locally](../README.md#run-locally) and create an account with sample details.
2. In **You**, enter an origin and destination, then choose a travel mode. Open the directions link to verify the route opens in Google Maps.
3. Select **Start Journey** and then **Simulate danger**. Select **I'm safe** before the 20-second countdown ends. The traveler dashboard should return to a safe state and record the check-in.
4. Select **Simulate danger** again and wait for the countdown to expire. Look for the simulated alerts in **Emergency Contact** and **Nearby Responder**.
5. In **Nearby Responder**, select **I can assist**, then **Mark as safe**. Return to **You** to see the resolved state.
6. Save a sample contact, sign out, and sign back into the same account. The contact should still appear. A new browser page starts with a fresh journey simulation.

The alert copy and responder counts are part of the simulation. Leave call buttons untouched during this walkthrough. Calls use a separate optional integration or the device dialer.

## Automated checks

Run `npm test` from the repository root. GitHub Actions runs the same command on Node.js 24 for pushes and pull requests.

The suite checks dashboard serving and health, signup and duplicate accounts, successful and failed login, session rotation and logout, contact and preference isolation, malformed requests, and disabled server-assisted calling. It starts the actual Node.js server on a loopback port with a temporary SQLite database, then stops the server and deletes the database. Browser interactions, Google Maps, geolocation, and live call delivery are outside its automated coverage.
