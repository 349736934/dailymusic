'use strict';
(function initializeProviderSidebar(global) {
  function escape(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }
  function render(sections, translate, detail) {
    return (sections || []).map(function (section) {
      var provider = String(section.providerId);
      function text(key, params) { return escape(translate(key, params)); }
      function action(name, key) {
        return '<button type="button" data-provider-catalog-action="' + name + '" data-provider-id="' + escape(provider) + '">' + text(key) + '</button>';
      }
      var html = '<section class="provider-playlist-section" data-provider-catalog="' + escape(provider) + '"><div class="local-playlist-toolbar"><span>' + text('providers.' + provider + '.name') + '</span></div>';
      if (section.status === 'signed_out') html += action('connect', 'providers.connect');
      else {
        html += (section.playlists || []).map(function (record) {
          var id = String(record.providerPlaylistId || record.id || '').replace(new RegExp('^' + provider + ':'), '');
          var card = '<div class="pl-card" role="button" tabindex="0" data-playlist-provider="' + escape(provider) + '" data-playlist-id="' + escape(id) + '" data-playlist-title="' + escape(record.name) + '">' +
            '<div class="local-playlist-main"><div class="provider-playlist-mark" aria-hidden="true">♫</div><div style="flex:1;min-width:0"><div class="pl-name">' + escape(record.name) + '</div><div class="pl-sub">' + text('playlists.trackCount', { count: record.trackCount || 0 }) + '</div></div></div></div>';
          return card + (detail ? detail(Object.assign({}, record, { id: id, readOnly: true, editable: false, subscribed: false }), provider) : '');
        }).join('');
        if (section.status === 'loading') html += '<p role="status" class="collect-empty">' + text('providers.loading') + '</p>';
        else if (section.status === 'error' || (section.pages && section.pages.playlists && section.pages.playlists.error)) html += '<p role="status" class="collect-empty">' + text('providers.error') + '</p>' + action('refresh', 'providers.retry');
        else if (!(section.playlists || []).length) html += '<p class="collect-empty">' + text('providers.empty') + '</p>';
        if (section.pages && section.pages.playlists && section.pages.playlists.hasMore) html += action('more', 'search.loadMore');
      }
      return html + '</section>';
    }).join('');
  }
  global.MineRadioProviderSidebar = Object.freeze({ render: render });
})(window);
