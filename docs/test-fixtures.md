# Test fixtures

The first fixtures cover a minimal catalogue, a standard catalogue of 100
movies and 20 series, and a load dataset of 10,000 movies and 50,000 episodes.
They use synthetic identities, no network and no ambient time. Each call
returns fresh data. The manual clock takes an explicit UTC instant and is
advanced independently per test.

These fixtures do not represent Sonarr or Radarr HTTP response contracts.
Add versioned provider fixtures and isolated service integration tests with
the adapter lots. Do not copy real catalogue entries, accounts or credentials.
