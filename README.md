# Haven

[Open the Haven guest demo](https://rawcdn.githack.com/vidhidalmia/Haven/5a09261c472402079d7a2c1a527777b781de8793/Haven.html?demo). If the host shows a notice, select **Open the page**. Guest changes reset on reload. Alerts and calls are simulated.

Haven is a hackathon prototype for planning a trip and rehearsing a missed safety check-in. It combines a traveler dashboard with simulated emergency contact and responder views. The project uses vanilla HTML, CSS, and JavaScript, a Node.js HTTP server, and SQLite.

**Demo scope.** Journey timers, safety scores, contact alerts, and responder activity are simulated in the browser. Haven does not automatically notify anyone, dispatch responders, or share live location with contacts. Use it as a demo, not as an emergency service.

## What you can try

- Create an account, sign back in, and manage emergency contacts and account preferences. These changes persist in SQLite.
- Enter an origin and destination and open walking, driving, or transit directions in Google Maps.
- Start a journey and select **Simulate danger**. Confirm you’re safe to cancel the 20-second check-in, or let it expire to see the simulated contact and responder alerts.

## Run locally

Requires [Node.js 24 or later](https://nodejs.org/). There are no npm dependencies to install.

```sh
git clone https://github.com/vidhidalmia/Haven.git
cd Haven
npm start
```

Open [http://localhost:3001](http://localhost:3001). The server creates `haven.sqlite` on first run. For the demo, sign up with a sample address such as `traveler@example.com` and use fictional contact details without selecting the call action. The map and directions use Google Maps and require internet access. The check-in simulation works without Twilio.

## Run the tests

```sh
npm test
```

The integration suite starts a local server on an available port, uses a temporary SQLite database, and checks the HTTP API with Node’s built-in test runner. It makes no calls to Google Maps or Twilio.

## Documentation

- [Architecture, configuration, and HTTP API](docs/architecture.md)
- [Demo walkthrough and testing guide](docs/demo-and-testing.md)
