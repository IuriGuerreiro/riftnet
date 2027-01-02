#[cfg(debug_assertions)]
mod dev_seed;

use std::sync::Arc;

use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::http::{HeaderName, HeaderValue, Method, header};
use axum::middleware;
use common::snowflake::Snowflake;
use metrics_exporter_prometheus::PrometheusHandle;
use tower_http::cors::{AllowCredentials, CorsLayer};

use crate::common::events::{EventBus, NatsEventBus};
use crate::common::mailer::{LogMailer, Mailer, SmtpMailer};
use crate::common::middleware::http_metrics;
use crate::common::middleware::rate_limit::RateLimiter;
use crate::common::shutdown::Shutdown;
use crate::common::storage::{S3Config, S3FileStore};
use crate::common::user_limits::{SocketSlots, UserLimiter};
use crate::config::Config;
use crate::features::attachments::models::StorageCaps;
use crate::features::attachments::repository::PgAttachmentRepo;
use crate::features::attachments::service::{AttachmentService, Limits};
use crate::features::auth::oauth::{Provider, ProviderKind};
use crate::features::auth::oauth_repo::PgOAuthRepo;
use crate::features::auth::oauth_service::OAuthService;
use crate::features::auth::passwords::Passwords;
use crate::features::auth::repository::PgAuthRepo;
use crate::features::auth::service::AuthService;
use crate::features::auth::tokens::TokenService;
use crate::features::bots::repository::PgBotRepo;
use crate::features::bots::service::BotService;
use crate::features::calls::media::NatsMediaClient;
use crate::features::calls::service::CallService;
use crate::features::conversations::repository::{
    ConversationRepo, ReadStateRepo, ScyllaConversationRepo,
};
use crate::features::conversations::service::ConversationService;
use crate::features::embeds::{self, CachedPreviewSource, EmbedService, HttpPreviewSource};
use crate::features::friends::repository::PgFriendRepo;
use crate::features::friends::service::FriendService;
use crate::features::messages::repository::{ScyllaMessageRepo, ScyllaReactionRepo};
use crate::features::messages::service::MessageService;
use crate::features::presence::repository::PgPreferenceRepository;
use crate::features::presence::service::PresenceService;
use crate::features::presence::store::RedisPresenceStore;
use crate::features::push::bus::PushEventBus;
use crate::features::push::fcm::{FcmSender, PushSender};
use crate::features::push::repository::PgPushRepo;
use crate::features::push::service::PushService;
use crate::features::push::shown::RedisShownStore;
use crate::features::safety::repository::{BlockRepo, PgBlockRepo, PgReportRepo};
use crate::features::safety::service::SafetyService;
use crate::features::servers::channel_service::ChannelMessageService;
use crate::features::servers::repository::PgServerRepo;
use crate::features::servers::service::ServerService;
use crate::features::settings::{self, SettingsService};
use crate::features::typing::service::TypingService;
use crate::features::users::image_store::ImageStore;
use crate::features::users::repository::{PgUserRepo, UserRepo};
use crate::features::users::service::UserService;
use crate::features::{
    attachments, auth, bots, friends, gateway, health, push, safety, servers, users,
};

#[derive(Clone)]
pub struct AppState {
    pub settings: Arc<SettingsService>,
    pub push: Arc<PushService>,
    pub embeds: Arc<EmbedService>,
    pub bots: Arc<BotService>,
    pub servers: Arc<ServerService>,
    pub channel_messages: Arc<ChannelMessageService>,
    pub attachments: Arc<AttachmentService>,
    pub auth: Arc<AuthService>,
    pub oauth: Arc<OAuthService>,
    pub images: Arc<ImageStore>,
    pub users: Arc<UserService>,
    pub conversations: Arc<ConversationService>,
    pub friends: Arc<FriendService>,
    pub safety: Arc<SafetyService>,
    pub messages: Arc<MessageService>,
    pub calls: Arc<CallService>,
    pub presence: Arc<PresenceService>,
    pub typing: Arc<TypingService>,
    pub tokens: Arc<TokenService>,
    pub limiter: Arc<RateLimiter>,
    pub web_origins: Arc<[HeaderValue]>,
    pub client_ip_header: Option<HeaderName>,
    pub user_limits: UserLimiter,
    pub socket_slots: SocketSlots,
    pub shutdown: Arc<Shutdown>,
    pub events: Arc<dyn EventBus>,
}

const MAX_BODY_BYTES: usize = 1024 * 1024;

pub async fn build(
    config: &Config,
    prometheus: PrometheusHandle,
    shutdown: Arc<Shutdown>,
) -> anyhow::Result<Router> {
    let pool = crate::common::db::connect(&config.database_url).await?;
    let scylla = crate::common::scylla::connect(
        &config.scylla_nodes,
        &config.scylla_keyspace,
        config.scylla_replication,
    )
    .await?;
    let redis = crate::common::redis::connect(&config.redis_url).await?;
    let events: Arc<dyn EventBus> = Arc::new(NatsEventBus::connect(&config.nats_url).await?);
    let ids = Arc::new(Snowflake::new(config.machine_id));
    let tokens = Arc::new(TokenService::from_key_file(
        &config.signing_key_file,
        !config.is_production(),
    )?);

    let user_repo: Arc<dyn UserRepo> = Arc::new(PgUserRepo::new(pool.clone()));
    let auth_repo = Arc::new(PgAuthRepo::new(pool.clone()));
    let passwords = Arc::new(Passwords::new(config.auth_concurrency));
    let mailer: Arc<dyn Mailer> = match &config.smtp_url {
        Some(url) => Arc::new(SmtpMailer::new(url, &config.mail_from)?),
        None => {
            tracing::warn!("SMTP_URL unset: emails are not sent");
            Arc::new(LogMailer {
                show_body: !config.is_production(),
            })
        }
    };

    let scylla_conversations = Arc::new(ScyllaConversationRepo::new(scylla.clone()).await?);
    let conversation_repo: Arc<dyn ConversationRepo> = scylla_conversations.clone();
    let read_state_repo: Arc<dyn ReadStateRepo> = scylla_conversations;
    let message_repo = Arc::new(ScyllaMessageRepo::new(scylla.clone()).await?);
    let reaction_repo = Arc::new(ScyllaReactionRepo::new(scylla).await?);
    let friend_repo = Arc::new(PgFriendRepo::new(pool.clone()));
    let block_repo: Arc<dyn BlockRepo> = Arc::new(PgBlockRepo::new(pool.clone()));
    let push_sender = match &config.fcm {
        Some(account) => Some(Arc::new(FcmSender::new(account.clone())?) as Arc<dyn PushSender>),
        None => {
            tracing::warn!("FCM_SERVICE_ACCOUNT unset: phone notifications are not sent");
            None
        }
    };
    let push = Arc::new(PushService::new(
        Arc::new(PgPushRepo::new(pool.clone())),
        Arc::new(RedisShownStore::new(redis.clone())),
        user_repo.clone(),
        conversation_repo.clone(),
        push_sender,
    ));
    let events: Arc<dyn EventBus> = if config.fcm.is_some() {
        Arc::new(PushEventBus::spawn(events, &push))
    } else {
        events
    };
    let user_limits = UserLimiter::new(redis.clone(), config.rate_limits);
    let socket_slots = SocketSlots::new(
        redis.clone(),
        crate::features::gateway::PRESENCE_TTL,
        config.rate_limits,
    );
    let embed_source = Arc::new(CachedPreviewSource::new(
        Arc::new(HttpPreviewSource::new()?),
        redis.clone(),
    ));
    let presence_store = Arc::new(RedisPresenceStore::new(
        redis,
        crate::features::gateway::PRESENCE_TTL,
    ));

    let file_store: Arc<S3FileStore> = Arc::new(S3FileStore::new(&S3Config {
        endpoint: &config.s3_endpoint,
        public_endpoint: config.s3_public_endpoint.as_deref(),
        region: &config.s3_region,
        bucket: &config.s3_bucket,
        access_key: &config.s3_access_key,
        secret_key: &config.s3_secret_key,
    }));
    if !config.is_production() {
        file_store.ensure_bucket().await?;
    }
    let attachment_service = Arc::new(AttachmentService::new(
        Arc::new(PgAttachmentRepo::new(pool.clone())),
        conversation_repo.clone(),
        Arc::new(PgServerRepo::new(pool.clone())),
        block_repo.clone(),
        file_store.clone(),
        ids.clone(),
        Limits {
            max_bytes: config.attachment_max_bytes,
            caps: StorageCaps {
                per_user: config.attachment_user_max_bytes,
                total: config.attachment_total_max_bytes,
            },
            min_free_bytes: config.attachment_min_free_bytes,
            ttl: std::time::Duration::from_secs(config.attachment_ttl_hours * 60 * 60),
        },
    ));
    attachments::spawn_cleanup(
        attachment_service.clone(),
        std::time::Duration::from_secs(60 * 60),
    );

    let media = Arc::new(NatsMediaClient::connect(&config.nats_url).await?);
    let calls = Arc::new(CallService::new(
        conversation_repo.clone(),
        block_repo.clone(),
        media.clone(),
        events.clone(),
        ids.clone(),
        config.h264,
    ));
    {
        let calls = calls.clone();
        media
            .notices(move |n| {
                let calls = calls.clone();
                async move { calls.media_notice(n).await }
            })
            .await?;
    }

    let friend_service = Arc::new(FriendService::new(
        friend_repo.clone(),
        user_repo.clone(),
        block_repo.clone(),
        events.clone(),
    ));

    let presence = Arc::new(PresenceService::new(
        presence_store,
        Arc::new(PgPreferenceRepository::new(pool.clone())),
        friend_repo.clone(),
        conversation_repo.clone(),
        block_repo.clone(),
        events.clone(),
    ));

    let auth = Arc::new(AuthService::new(
        passwords.clone(),
        user_repo.clone(),
        auth_repo.clone(),
        tokens.clone(),
        ids.clone(),
        events.clone(),
        mailer,
    ));
    let images = Arc::new(ImageStore::new(file_store));
    let web_origins: Arc<[HeaderValue]> = config
        .cors_origins
        .iter()
        .filter(|origin| {
            url::Url::parse(origin).is_ok_and(|url| {
                matches!(url.scheme(), "http" | "https")
                    && url.origin().ascii_serialization() == **origin
            })
        })
        .filter_map(|origin| origin.parse().ok())
        .collect();
    let state = AppState {
        web_origins: web_origins.clone(),
        images: images.clone(),
        push,
        client_ip_header: config.client_ip_header.clone(),
        embeds: Arc::new(EmbedService::new(embed_source)),
        settings: Arc::new(SettingsService::new(
            pool.clone(),
            conversation_repo.clone(),
        )),
        bots: Arc::new(BotService::new(
            Arc::new(PgBotRepo::new(pool.clone())),
            ids.clone(),
            events.clone(),
        )),
        servers: Arc::new(ServerService::new(
            Arc::new(PgServerRepo::new(pool.clone())),
            ids.clone(),
            events.clone(),
        )),
        channel_messages: Arc::new(ChannelMessageService::new(
            Arc::new(PgServerRepo::new(pool.clone())),
            message_repo.clone(),
            reaction_repo.clone(),
            attachment_service.clone(),
            events.clone(),
            ids.clone(),
        )),
        attachments: attachment_service.clone(),
        auth: auth.clone(),
        oauth: Arc::new(OAuthService::new(
            config
                .google
                .clone()
                .map(|c| Provider::new(ProviderKind::Google, c))
                .into_iter()
                .collect(),
            Arc::new(PgOAuthRepo::new(pool.clone())),
            auth,
            ids.clone(),
            &config.api_public_url,
            &config.cors_origins,
        )),
        messages: Arc::new(MessageService::new(
            message_repo.clone(),
            reaction_repo,
            conversation_repo.clone(),
            block_repo.clone(),
            events.clone(),
            ids.clone(),
            attachment_service.clone(),
        )),
        conversations: Arc::new(ConversationService::new(
            conversation_repo.clone(),
            read_state_repo,
            message_repo.clone(),
            user_repo.clone(),
            block_repo.clone(),
            events.clone(),
            ids.clone(),
            calls.clone(),
        )),
        typing: Arc::new(TypingService::new(
            conversation_repo.clone(),
            block_repo.clone(),
            events.clone(),
        )),
        calls: calls.clone(),
        presence: presence.clone(),
        users: Arc::new(UserService::new(
            user_repo.clone(),
            images,
            friend_repo,
            conversation_repo.clone(),
            block_repo.clone(),
            events.clone(),
        )),
        safety: Arc::new(SafetyService::new(
            block_repo,
            Arc::new(PgReportRepo::new(pool.clone())),
            user_repo.clone(),
            conversation_repo.clone(),
            message_repo,
            friend_service.clone(),
            calls,
            presence,
            events.clone(),
            ids.clone(),
        )),
        friends: friend_service,
        tokens,
        limiter: Arc::new(RateLimiter::new(config.rate_limits)),
        user_limits,
        socket_slots,
        shutdown,
        events,
    };

    #[cfg(debug_assertions)]
    if let Some(password) = config.dev_seed_password() {
        dev_seed::seed(&state, &*auth_repo, &passwords, &ids, &password).await?;
    }

    state.presence.spawn_recovery(state.shutdown.clone());

    let origins: Vec<HeaderValue> = config
        .cors_origins
        .iter()
        .filter_map(|o| o.parse().ok())
        .collect();
    let cors = CorsLayer::new()
        .allow_origin(origins)
        .allow_credentials(AllowCredentials::predicate(move |origin, _| {
            web_origins.contains(origin)
        }))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::PATCH,
            Method::DELETE,
        ])
        .allow_headers([
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            HeaderName::from_static(auth::session::SESSION_HEADER),
            header::HeaderName::from_static(attachments::CHUNK_HASH_HEADER),
        ]);

    Ok(Router::new()
        .merge(health::routes(prometheus))
        .merge(auth::routes())
        .merge(bots::routes())
        .merge(users::routes())
        .merge(settings::routes())
        .merge(push::routes())
        .merge(friends::routes())
        .merge(safety::routes())
        .merge(servers::routes())
        .merge(attachments::routes())
        .merge(embeds::routes())
        .merge(gateway::routes())
        .layer(DefaultBodyLimit::max(MAX_BODY_BYTES))
        .layer(middleware::from_fn(http_metrics::track))
        .layer(cors)
        .with_state(state))
}
