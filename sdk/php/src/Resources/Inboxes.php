<?php

declare(strict_types=1);

namespace Delivrie\Resources;

/** Inboxes and their settings: addresses on your receiving domains, or instant ones on agents.delivrie.io. */
final class Inboxes extends Resource
{
    /** Filters: pod (id, client_id or "none"), client_id. */
    public function list(array $filters = []): array
    {
        return $this->client->request('GET', '/inboxes', null, self::page($filters));
    }

    /** Leave out address for an instant agents.delivrie.io address (username picks the name). */
    public function create(array $params = []): array
    {
        return $this->client->request('POST', '/inboxes', $params);
    }

    public function get(string $idOrAddress): array
    {
        return $this->client->request('GET', '/inboxes/' . self::id($idOrAddress));
    }

    public function update(string $idOrAddress, array $changes): array
    {
        return $this->client->request('PATCH', '/inboxes/' . self::id($idOrAddress), $changes);
    }

    public function remove(string $idOrAddress): array
    {
        return $this->client->request('DELETE', '/inboxes/' . self::id($idOrAddress));
    }

    public function agentRuns(string $idOrAddress, array $params = []): array
    {
        return $this->client->request('GET', '/inboxes/' . self::id($idOrAddress) . '/agent-runs', null, self::page($params));
    }
}
