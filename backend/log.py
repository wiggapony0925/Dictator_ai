import logging
import os
import sys
# import pyfiglet (Optional now)
try:
    from colorama import init, Fore, Style
    # Initialize colorama for terminal colors
    init(autoreset=True)
except ImportError:
    # Dummy implementations if colorama is missing
    class DummyColor:
        def __getattr__(self, name):
            return ""
    Fore = DummyColor()
    Style = DummyColor()
    def init(**kwargs):
        pass

from flask import request

class GoalMineFormatter(logging.Formatter):
    """
    Custom formatter for Terminal Output with colors and component names.
    """
    COLORS = {
        'DEBUG': Fore.CYAN,
        'INFO': Fore.GREEN,
        'WARNING': Fore.YELLOW,
        'ERROR': Fore.RED,
        'CRITICAL': Fore.MAGENTA + Style.BRIGHT,
    }

    def format(self, record):
        log_color = self.COLORS.get(record.levelname, Fore.WHITE)
        comp_name = f"[{record.name}]"
        
        # Clean terminal output: Component -> Message
        if record.levelname == 'INFO':
            return f"{log_color}{comp_name} {record.getMessage()}"
        else:
            return f"{log_color}{record.levelname}: {comp_name} {record.getMessage()}"

def setup_logging():
    """
    Centralized logging configuration.
    Initializes both file and console handlers.
    """
    # 1. Reset Root Logger handlers to avoid duplicates
    for handler in logging.root.handlers[:]:
        logging.root.removeHandler(handler)

    # 2. Base Configuration for Root (Catch-all)
    logging.basicConfig(level=logging.WARNING)

    # 3. Main Logger
    log_level_str = os.getenv('LOG_LEVEL', 'INFO').upper()
    log_level = getattr(logging, log_level_str, logging.INFO)

    main_logger = logging.getLogger("GoalMine")
    # Set main logger to DEBUG so handlers can decide what to show
    main_logger.setLevel(logging.DEBUG)
    main_logger.propagate = False

    # 4. Handlers
    # File Handler: Detailed for debugging, persistent in app.log
    file_handler = None
    try:
        file_handler = logging.FileHandler('app.log', mode='w')
        file_handler.setLevel(logging.DEBUG)
        file_format = logging.Formatter('%(asctime)s | %(levelname)-8s | [%(name)s] | %(message)s')
        file_handler.setFormatter(file_format)
    except OSError as e:
        print(f"CRITICAL: Could not create log file (Disk full?): {e}", file=sys.stderr)

    # Console Handler: Optimized for clean terminal viewing
    console_handler = logging.StreamHandler()
    # FORCE DEBUG FOR NOW per user request to "log everything"
    console_handler.setLevel(logging.DEBUG) 
    console_handler.setFormatter(GoalMineFormatter())

    
    if file_handler:
        main_logger.addHandler(file_handler)
    main_logger.addHandler(console_handler)

    # Suppress external noise UNLESS detailed logging is on
    detailed_logging = os.getenv('DETAILED_LOGGING', 'True').lower() == 'true' # Default to True for debugging
    
    if not detailed_logging:
        for noisy_lib in ["werkzeug", "openai", "httpx", "httpcore", "apscheduler", "supabase", "postgrest", "urllib3"]:
            logging.getLogger(noisy_lib).setLevel(logging.WARNING)
        
        # Extra quiet for werkzeug (Flask logs) if not in debug
        logging.getLogger("werkzeug").setLevel(logging.ERROR)
    else:
        # If detailed logging is on, set them to INFO so we see API calls
        for noisy_lib in ["openai", "httpx", "httpcore", "apscheduler", "supabase", "postgrest"]:
            logging.getLogger(noisy_lib).setLevel(logging.INFO)
            # Ensure they propagate to our handlers (or attach handlers directly)
            l = logging.getLogger(noisy_lib)
            if not l.handlers:
                 l.addHandler(file_handler)
                 if log_level == logging.DEBUG:
                     l.addHandler(console_handler)

    return main_logger

# Singleton-ish accessor
logger = setup_logging()

def get_logger(name="GoalMine"):
    """
    Helper to get a sub-logger that inherits from the main GoalMine configuration.
    Example usage: logger = get_logger("Tactics")
    """
    if not name.startswith("GoalMine"):
        full_name = f"GoalMine.{name}"
    else:
        full_name = name
        
    logger = logging.getLogger(full_name)
    # Child loggers propagate to the parent "GoalMine" logger
    logger.propagate = True 
    return logger

def register_request_logger(app):
    """
    Cleaner Flask request logging.
    """
    net_logger = get_logger("Network")
    
    @app.after_request
    def log_response(response):
        detailed = os.getenv('DETAILED_LOGGING', 'False').lower() == 'true'
        # We only care about matching/webhook logs to keep terminal noise down, unless detailed
        if detailed or request.path.startswith("/api") or request.path.startswith("/convert") or request.path.startswith("/speak"):
            status = response.status_code
            symbol = "🟢" if status < 400 else "🔴"
            net_logger.info(f"{symbol} {request.method} {request.path} -> {status}")
        return response

def print_start_banner():
    """
    Prints a premium startup banner.
    """
    # Only print inside the Reloader process (when live) to avoid double print on startup
    # or if strictly not in debug mode (production).
    if os.environ.get("WERKZEUG_RUN_MAIN") == "true" or not os.environ.get("FLASK_DEBUG"):
        try:
            try:
                import pyfiglet
                ascii_banner = pyfiglet.figlet_format("GoalMine AI")
                print(Fore.CYAN + ascii_banner)
            except ImportError:
                print(Fore.CYAN + "=== GoalMine AI ===")
            print(Fore.GREEN + "🚀 GoalMine AI Prediction Engine — v2.0 'Ghost Logic' Active")
            print(Fore.WHITE + "------------------------------------------------------------")
            
            # Check Database (Example check, customize as needed)
            db_key = os.getenv("OPENAI_API_KEY") # Just checking a key example
            db_msg = Fore.GREEN + "AI Engine: ONLINE" if db_key else Fore.RED + "AI Engine: OFFLINE (Check Key)"
            print(f"🧠 {db_msg}")
            
            print(Fore.YELLOW + "🤖 Agents: [Tactics, Logistics, Market, Narrative] -> WAITING")
            print(Fore.WHITE + "------------------------------------------------------------\n")
        except Exception as e:
            print(f"Banner Error: {e}")
