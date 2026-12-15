import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import RNBootSplash

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
  // SceneDelegate creates the window and mirrors it here, because some native
  // code (Reanimated's keyboard observer, React Native's LogBox) still reads
  // UIApplication.shared.delegate.window.
  var window: UIWindow?

  var reactNativeDelegate: ReactNativeDelegate?
  var reactNativeFactory: RCTReactNativeFactory?

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    let delegate = ReactNativeDelegate()
    let factory = RCTReactNativeFactory(delegate: delegate)
    delegate.dependencyProvider = RCTAppDependencyProvider()

    reactNativeDelegate = delegate
    reactNativeFactory = factory

    // React Native starts in SceneDelegate, once UIKit has connected the
    // scene the window must belong to.

    // The PrivacyShield native module (local pod) can't reference this class
    // directly, so it requests dismissal via this notification.
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handlePrivacyShieldHideRequest),
      name: Notification.Name("FreighterPrivacyShieldHide"),
      object: nil
    )
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(handleSystemPromptChange(_:)),
      name: Notification.Name("FreighterSystemPromptChange"),
      object: nil
    )

    return true
  }

  @objc private func handlePrivacyShieldHideRequest() {
    // hidePrivacyShield no-ops unless the app is active, so a hide() that
    // lands during a background bounce won't expose the wallet.
    DispatchQueue.main.async { [weak self] in
      self?.hidePrivacyShield()
    }
  }

  // Posted on the main thread by the PrivacyShield module before it resolves,
  // so the flag is set before JS starts the prompt.
  @objc private func handleSystemPromptChange(_ notification: Notification) {
    let active = notification.userInfo?["active"] as? Bool ?? false
    systemPromptActiveUntil =
      active ? Date().addingTimeInterval(Self.systemPromptMaxDuration) : nil
  }

  // Privacy shield: cover wallet content with the Varial lockup when the app is
  // backgrounded, so the OS app-switcher snapshot never reveals it. SceneDelegate
  // raises it from sceneWillResignActive: the app switcher shows the app's live
  // view while it is only inactive, before didEnterBackground ever fires.
  //
  // Exception: system prompts the app opens itself (Face ID, the paste
  // permission alert) also make it inactive, so JS flags them and the inactive
  // raise is skipped while one is open.
  //
  // If the app returns to active without having backgrounded (Control Center,
  // a switcher peek), the shield drops at once: JS doesn't record a background
  // on "inactive", so there is no lock decision to wait for.
  //
  // After a real background, the shield stays up until JS finishes the
  // auto-lock decision and calls PrivacyShield.hide() (the PrivacyShield pod
  // posts the FreighterPrivacyShieldHide notification observed above), so a
  // soft-lock overlay can mount before the wallet is revealed (no flash of
  // the unlocked screen). The fallback timer guarantees it can never get
  // stuck if JS doesn't run, and degrades to a bounded splash if the
  // PrivacyShield pod isn't installed (run `pod install`).
  private var privacyWindow: UIWindow?
  private var privacyShieldFallbackTimer: Timer?
  private static let privacyShieldFallbackTimeout: TimeInterval = 1.0
  // True once the app has backgrounded since the shield went up; cleared when
  // the shield is hidden.
  private var privacyShieldNeedsLockDecision = false
  // Set while a system prompt the app opened is up. Expires on its own so a
  // missed clear from JS can't disable the inactive shield for long.
  private var systemPromptActiveUntil: Date?
  private static let systemPromptMaxDuration: TimeInterval = 30

  /// The shield's own view: the Varial lockup on the page colour, built in
  /// code rather than reusing BootSplash.storyboard. That storyboard is a
  /// plain page-colour screen so the JS splash animation owns the launch
  /// sequence, and the shield must not follow it into being blank.
  ///
  /// PrivacyShieldLogo carries its own dark variant and systemBackground
  /// follows the scheme, so the shield tracks the app's theme like everything else.
  private static func makePrivacyShieldViewController() -> UIViewController {
    let controller = UIViewController()
    controller.view.backgroundColor = .systemBackground

    guard let logo = UIImage(named: "PrivacyShieldLogo") else {
      return controller
    }

    let imageView = UIImageView(image: logo)
    imageView.contentMode = .scaleAspectFit
    imageView.translatesAutoresizingMaskIntoConstraints = false
    controller.view.addSubview(imageView)

    NSLayoutConstraint.activate([
      imageView.centerXAnchor.constraint(equalTo: controller.view.centerXAnchor),
      imageView.centerYAnchor.constraint(equalTo: controller.view.centerYAnchor),
      imageView.widthAnchor.constraint(equalToConstant: 128),
      imageView.heightAnchor.constraint(equalToConstant: 151),
    ])

    return controller
  }

  // Called from SceneDelegate.sceneWillResignActive and sceneDidEnterBackground.
  func showPrivacyShield(in windowScene: UIWindowScene, backgrounded: Bool) {
    if backgrounded {
      privacyShieldNeedsLockDecision = true
      systemPromptActiveUntil = nil
    } else if let until = systemPromptActiveUntil, Date() < until {
      return
    }
    // Cancel any fallback timer pending from a previous resume so it can't fire
    // during this new inactive/background period and tear down the shield.
    privacyShieldFallbackTimer?.invalidate()
    privacyShieldFallbackTimer = nil

    if let shield = privacyWindow {
      // Still up on this scene from an earlier inactive or background.
      if shield.windowScene === windowScene { return }
      // Left on a scene UIKit has since disconnected, where it covers nothing.
      shield.isHidden = true
    }
    // A window is only shown once it belongs to a scene.
    let overlay = UIWindow(windowScene: windowScene)
    // Appearance.setColorScheme only restyles windows that existed when it
    // ran, so a fresh shield must copy the app's theme override itself.
    overlay.overrideUserInterfaceStyle = window?.overrideUserInterfaceStyle ?? .unspecified
    overlay.windowLevel = .alert + 1
    overlay.rootViewController = Self.makePrivacyShieldViewController()
    overlay.isHidden = false
    privacyWindow = overlay
  }

  // Called from SceneDelegate.sceneDidBecomeActive.
  func privacyShieldSceneDidBecomeActive() {
    guard privacyWindow != nil else { return }
    if !privacyShieldNeedsLockDecision { hidePrivacyShield() }
    // Backup for both paths, so the shield can't stay up if JS never calls hide().
    guard privacyWindow != nil else { return }
    privacyShieldFallbackTimer?.invalidate()
    privacyShieldFallbackTimer = Timer.scheduledTimer(
      withTimeInterval: Self.privacyShieldFallbackTimeout,
      repeats: false
    ) { [weak self] _ in
      self?.hidePrivacyShield()
    }
  }

  // Called from the PrivacyShield native module once JS has settled the lock
  // decision (and any lock overlay has mounted). Must run on the main thread.
  func hidePrivacyShield() {
    // Only reveal while the app is actually active: a JS hide() or fallback
    // timer that lands during a background bounce must not expose the wallet.
    // Checks the scene, not UIApplication.applicationState, which still reads
    // .inactive inside sceneDidBecomeActive.
    guard privacyWindow?.windowScene?.activationState == .foregroundActive else { return }
    privacyShieldFallbackTimer?.invalidate()
    privacyShieldFallbackTimer = nil
    privacyWindow?.isHidden = true
    privacyWindow = nil
    privacyShieldNeedsLockDecision = false
  }
}

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }

  override func customize(_ rootView: RCTRootView) {
    super.customize(rootView)
    // Same reason as the window's background: the root view must not be
    // see-through while the JS splash is still coming up.
    rootView.backgroundColor = .systemBackground
    RNBootSplash.initWithStoryboard("BootSplash", rootView: rootView)
  }
}
