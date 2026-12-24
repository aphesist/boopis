fn main() {
    match serde_json::to_string_pretty(&hx_sandbox::capabilities()) {
        Ok(json) => println!("{json}"),
        Err(e) => eprintln!("cannot serialise capabilities: {e}"),
    }
}
