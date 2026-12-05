<?php

declare(strict_types=1);

namespace Delivrie\Resources;

/** Pods: groups of inboxes kept apart, e.g. one per customer of your product. */
final class Pods extends Resource
{
    public function list(array $filters = []): array
    {
        return $this->client->request('GET', '/pods', null, self::page($filters));
    }

    /** ['name' => ..., 'client_id' => ..., 'metadata' => [...]]; the same client_id returns the same pod. */
    public function create(array $params): array
    {
        return $this->client->request('POST', '/pods', $params);
    }

    public function get(string $idOrClientId): array
    {
        return $this->client->request('GET', '/pods/' . self::id($idOrClientId));
    }

    public function update(string $idOrClientId, array $changes): array
    {
        return $this->client->request('PATCH', '/pods/' . self::id($idOrClientId), $changes);
    }

    public function remove(string $idOrClientId): array
    {
        return $this->client->request('DELETE', '/pods/' . self::id($idOrClientId));
    }
}
