import ExpoModulesCore
import Foundation

// Expo Widgets posts App Intent events to NotificationCenter. Its own
// observer is not installed until JavaScript subscribes, so capture the
// launch window only. Switch to Expo's listener after SQLite recovery.
private final class LaunchActions {
  static let shared = LaunchActions()
  private let lock = NSLock()
  private var pending: [[String: Any]] = []
  private var capturing = true

  func observe() {
    NotificationCenter.default.addObserver(
      self, selector: #selector(receive(_:)),
      name: Notification.Name("onExpoWidgetsUserInteraction"), object: nil
    )
  }

  @objc private func receive(_ notification: Notification) {
    guard let data = notification.userInfo?["eventData"] as? [String: Any],
          let target = data["target"] as? String,
          let timestamp = data["timestamp"] as? NSNumber else { return }
    let parts = target.split(separator: ":", maxSplits: 1)
    guard parts.count == 2, ["shorten", "extend", "skip"].contains(String(parts[0])) else { return }
    lock.lock()
    defer { lock.unlock() }
    if capturing {
      pending.append(["id": String(parts[1]), "action": String(parts[0]), "timestamp": timestamp])
    }
  }

  func take() -> [[String: Any]] {
    NotificationCenter.default.removeObserver(self)
    lock.lock()
    defer { lock.unlock() }
    capturing = false
    let actions = pending
    pending.removeAll()
    return actions
  }
}

public final class RestLaunchSubscriber: ExpoAppDelegateSubscriber {
  public func subscriberDidRegister() {
    LaunchActions.shared.observe()
  }
}

public final class RestLaunchModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OpenFitRestLaunch")
    Function("takeActions") {
      LaunchActions.shared.take()
    }
  }
}
