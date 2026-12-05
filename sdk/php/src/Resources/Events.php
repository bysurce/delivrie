<?php

declare(strict_types=1);

namespace Delivrie\Resources;

final class Events extends Resource
{
    /** Records an event for a contact; live automations listening for it start. @param array{event: string, email: string, data?: array} $params */
    public function send(array $params): array
    {
        return $this->client->request('POST', '/events', $params);
    }

    public function list(): array
    {
        return $this->client->request('GET', '/events');
    }

    /** Live events after $since (polling). For a stream, open a WebSocket to /events/live. */
    public function live(?int $since = null, array $filters = []): array
    {
        return $this->client->request('GET', '/events/live', null, self::page(['since' => $since] + $filters));
    }
}
