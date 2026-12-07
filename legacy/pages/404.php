<?php
require_once __DIR__ . '/../inc/common.php';
$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };

$content = rcoms_page_head(
  'Workspace · 404',
  'Page not found',
  'The page you were looking for does not exist.',
  '<a class="btn btn-soft" href="' . rcoms_url('/') . '">Back to workspace</a>'
) . rcoms_empty_state('x', '404', 'Nothing lives here. Head back to the workspace to continue.', '<a class="btn" href="' . rcoms_url('/') . '">Go back</a>');

rcoms_layout('404', $content, $user);
