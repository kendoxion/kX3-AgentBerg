use kx3_remote_client::{Kx3RemoteClient, RemoteCommand};

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 3 {
        eprintln!(
            "Usage:\n  kx3-remote-cli pair <kx3remote://pair?...> [device_name]\n  kx3-remote-cli watch <http://host:port> <bearer_token>"
        );
        std::process::exit(2);
    }

    match args[1].as_str() {
        "pair" => {
            let uri = &args[2];
            let device = args.get(3).map(String::as_str).unwrap_or("KX3-Remote-CLI");
            let (mut client, parsed) =
                Kx3RemoteClient::from_pairing_uri(uri).expect("invalid pairing URI");
            let res = client
                .pair(&parsed.pin, device, "cli")
                .await
                .expect("pairing failed");
            println!(
                "Paired with {} ({})\nToken: {}",
                res.host_name, res.host_fingerprint, res.token
            );
        }
        "watch" => {
            if args.len() < 4 {
                eprintln!("Missing bearer token");
                std::process::exit(2);
            }
            let client = Kx3RemoteClient::new(&args[2], Some(args[3].clone()));
            let health = client.health().await.expect("health failed");
            println!("Connected to {} v{}", health.host_name, health.version);
            let (tx, mut rx) = client.connect_events().await.expect("ws failed");
            let _ = tx.send(RemoteCommand::Ping { nonce: 1 }).await;
            let _ = tx.send(RemoteCommand::RequestSnapshot).await;
            while let Some(ev) = rx.recv().await {
                println!("{}", serde_json::to_string(&ev).unwrap_or_default());
            }
        }
        other => {
            eprintln!("Unknown subcommand: {other}");
            std::process::exit(2);
        }
    }
}
