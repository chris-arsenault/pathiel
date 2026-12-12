use sqlx::{
    PgPool,
    postgres::{PgConnectOptions, PgPoolOptions, PgSslMode},
};
use std::env;

const RDS_CA_BUNDLE: &[u8] = include_bytes!("../certs/rds-global-bundle.pem");

pub fn install_rustls_provider() {
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
}

pub async fn connect_from_env() -> Result<PgPool, Box<dyn std::error::Error + Send + Sync>> {
    if let Ok(url) = env::var("DATABASE_URL") {
        let pool = PgPoolOptions::new()
            .max_connections(10)
            .connect(&url)
            .await?;
        return Ok(pool);
    }

    let host = env::var("DB_HOST")?;
    let port: u16 = env::var("DB_PORT")
        .unwrap_or_else(|_| "5432".into())
        .parse()?;
    let database = env::var("DB_NAME")?;
    let username = env::var("DB_USERNAME")?;
    let password = env::var("DB_PASSWORD")?;

    let options = PgConnectOptions::new()
        .host(&host)
        .port(port)
        .database(&database)
        .username(&username)
        .password(&password)
        .ssl_mode(PgSslMode::VerifyCa)
        .ssl_root_cert_from_pem(RDS_CA_BUNDLE.to_vec());

    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect_with(options)
        .await?;
    Ok(pool)
}

pub async fn run_migrations(pool: &PgPool) -> Result<(), sqlx::migrate::MigrateError> {
    sqlx::migrate!("../db/migrations").run(pool).await
}
