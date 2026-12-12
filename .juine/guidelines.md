
### Project Overview

This is an Obsidian plugin called "Obstrlish" that enables users to publish their markdown notes directly from Obsidian 
to the Nostr decentralized social network. The plugin handles long-form content, Kind 30023, publishing, image uploads, 
and bookmark management.

## Architecture

### Core Components

**NostrWriterPlugin (main.ts)**
- Main plugin class that extends Obsidian's Plugin
- Manages plugin lifecycle, settings, UI components (ribbon icons, status bar)
- Handles publish commands and modal interactions
- Coordinates between NostrService and various UI views

**NostrService (src/service/NostrService.ts)**
- Core service handling all Nostr protocol interactions
- Looks up the writer's NIP-65 relay list (kind 10002) and publishes to its write relays, using nostr-tools
- Handles event creation, signing, and publishing
- Supports multiple user profiles and image upload integration
- Manages bookmark and highlight retrieval from Nostr relays

**ImageUploadService (src/service/ImageUploadService.ts)**
- Handles image upload to Nostr-compatible image hosting services
- Processes inline images in markdown content
- Manages banner image uploads for articles

### UI Components

**Modal Components**
- `ConfirmPublishModal.ts` - Confirmation dialog before publishing
- `ShortFormModal.ts` - Modal for writing short-form notes

**View Components**
- `PublishedView.ts` - Shows previously published notes
- `ReaderView.ts` - Displays user's Nostr bookmarks
- `HighlightsView.ts` - Shows user's Nostr highlights
- `settings.ts` - Plugin settings interface

### Key Features Architecture

**Publishing Flow**
1. User triggers publish via ribbon icon or command
2. ConfirmPublishModal collects metadata (title, summary, tags, profile)
3. NostrService processes markdown content, uploads images, creates Nostr event
4. Event is published to the write relays in the writer's Nostr relay list
5. Published event metadata is saved to `published.json`

**Multi-Profile Support**
- Users can configure multiple Nostr identities
- Each profile has its own private key (nsec format)
- Publishing can be done under any configured profile

**Image Handling**
- Inline images in markdown are automatically detected
- Images are uploaded to configurable blossom servers
- Original image references are replaced with hosted URLs
- Supports banner images for articles

**Relay Management**
- No publishing relays are configured in the plugin
- The writer's NIP-65 relay list (kind 10002) is looked up when the publish dialog opens; its write relays are shown read-only in the dialog and the settings
- Publishing is refused when there is no relay list or it cannot be looked up
- Discovery relays are used only to find the list, never to publish
- Connections are opened for a lookup or a publish and closed afterwards
