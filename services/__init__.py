"""Services package for Locket Custom Studio."""

from services.config_builder import (
    build_remote_config_script,
    extract_base_config_from_js,
    sanitize_firebase_entries,
    validate_and_strip_dom,
)
from services.filter_manager import (
    create_caption,
    create_filter,
    delete_caption,
    delete_filter,
    get_presets,
    get_stats,
    list_captions,
    list_filters,
)
from services.module_exporter import (
    ADBLOCK_DOMAINS,
    DEFAULT_DOH_URL,
    SPOTIFY_AD_DOMAINS,
    SPOTIFY_MITM_HOSTS,
    YOUTUBE_MITM_HOSTS,
    generate_conf,
    generate_loon_module,
    generate_sgmodule,
)

__all__ = [
    "build_remote_config_script",
    "extract_base_config_from_js",
    "sanitize_firebase_entries",
    "validate_and_strip_dom",
    "create_caption",
    "create_filter",
    "delete_caption",
    "delete_filter",
    "get_presets",
    "get_stats",
    "list_captions",
    "list_filters",
    "ADBLOCK_DOMAINS",
    "DEFAULT_DOH_URL",
    "SPOTIFY_AD_DOMAINS",
    "SPOTIFY_MITM_HOSTS",
    "YOUTUBE_MITM_HOSTS",
    "generate_conf",
    "generate_loon_module",
    "generate_sgmodule",
]
