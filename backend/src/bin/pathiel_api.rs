use lambda_http::{Error, Request, run, service_fn};
use pathiel::{
    application::Application,
    content::Store,
    db,
    lambda_api::{LambdaState, handle_request},
    uploads::Media,
};
use std::{env, sync::Arc};

#[tokio::main]
async fn main() -> Result<(), Error> {
    db::install_rustls_provider();
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::from_default_env())
        .json()
        .init();

    let pool = db::connect_from_env().await?;
    let owner_subject = env::var("OWNER_SUBJECT").ok();
    let state = Arc::new(LambdaState {
        app: Application::new(Store { pool }, owner_subject).with_media(Media::from_env()),
        api_base_url: env::var("API_BASE_URL").unwrap_or_default(),
        allowed_origin: env::var("APP_BASE_URL").unwrap_or_else(|_| "*".into()),
    });

    run(service_fn(move |request: Request| {
        let state = Arc::clone(&state);
        async move { handle_request(request, &state).await }
    }))
    .await
}
