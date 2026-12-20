import java.lang.reflect.Array;
import java.lang.reflect.Field;
import java.lang.reflect.Method;

public final class LoopbackDynamoDB {

    private static final String HOST = "127.0.0.1";
    private static final int PORT = 8000;

    private static Class<?> findRunner() throws Exception {

        String[] candidates = {
            "software.amazon.dynamodb.services.local.main.ServerRunner",
            "com.amazonaws.services.dynamodbv2.local.main.ServerRunner",
            "com.amazonaws.services.dynamodbv2.local.serverRunner.ServerRunner",
            "software.amazon.dynamodb.services.local.serverRunner.ServerRunner"
        };

        for (String name : candidates) {
            try {
                Class<?> type = Class.forName(name);

                type.getMethod(
                    "createServerFromCommandLineArgs",
                    String[].class
                );

                System.out.println(
                    "[RailAware] Compatible server factory: " + name
                );

                return type;

            } catch (
                ClassNotFoundException |
                NoSuchMethodException ignored
            ) {
                // Try the next known implementation.
            }
        }

        throw new IllegalStateException(
            "No compatible DynamoDB Local server factory found"
        );
    }

    private static Field findField(
        Class<?> type,
        String name
    ) throws Exception {

        while (type != null) {

            try {
                Field field = type.getDeclaredField(name);
                field.setAccessible(true);
                return field;

            } catch (NoSuchFieldException ignored) {
                type = type.getSuperclass();
            }
        }

        throw new NoSuchFieldException(name);
    }

    public static void main(String[] args) throws Exception {

        Class<?> runner = findRunner();

        Method factory = runner.getMethod(
            "createServerFromCommandLineArgs",
            String[].class
        );

        Object proxy = factory.invoke(
            null,
            (Object) args
        );

        if (proxy == null) {
            throw new IllegalStateException(
                "Database server factory returned null"
            );
        }

        Field serverField = findField(
            proxy.getClass(),
            "server"
        );

        Object server = serverField.get(proxy);

        if (server == null) {
            throw new IllegalStateException(
                "Embedded server unavailable"
            );
        }

        Method isStarted =
            server.getClass().getMethod("isStarted");

        Method isStopped =
            server.getClass().getMethod("isStopped");

        if (
            Boolean.TRUE.equals(isStarted.invoke(server)) ||
            !Boolean.TRUE.equals(isStopped.invoke(server))
        ) {
            throw new IllegalStateException(
                "Database server is not in stopped state"
            );
        }

        Object connectors = server.getClass()
            .getMethod("getConnectors")
            .invoke(server);

        if (Array.getLength(connectors) != 1) {
            throw new IllegalStateException(
                "Expected exactly one database connector"
            );
        }

        Object connector = Array.get(connectors, 0);

        Method setHost = connector.getClass()
            .getMethod("setHost", String.class);

        Method getHost = connector.getClass()
            .getMethod("getHost");

        Method getPort = connector.getClass()
            .getMethod("getPort");

        setHost.invoke(connector, HOST);

        if (!HOST.equals(getHost.invoke(connector))) {
            throw new IllegalStateException(
                "Loopback binding configuration failed"
            );
        }

        int port = ((Number) getPort.invoke(connector))
            .intValue();

        if (port != PORT) {
            throw new IllegalStateException(
                "Unexpected database port: " + port
            );
        }

        Method stop = proxy.getClass().getMethod("stop");

        Runtime.getRuntime().addShutdownHook(
            new Thread(() -> {
                try {
                    stop.invoke(proxy);
                } catch (Exception error) {
                    System.err.println(
                        "[RailAware] Database shutdown failed"
                    );
                }
            })
        );

        System.out.println(
            "[RailAware] Database connector configured: "
            + HOST + ":" + port
        );

        server.getClass()
            .getMethod("start")
            .invoke(server);

        if (!Boolean.TRUE.equals(isStarted.invoke(server))) {
            throw new IllegalStateException(
                "Database server failed to start"
            );
        }

        if (!HOST.equals(getHost.invoke(connector))) {
            stop.invoke(proxy);

            throw new IllegalStateException(
                "Database connector host changed"
            );
        }

        System.out.println(
            "[RailAware] Loopback database server started"
        );

        server.getClass()
            .getMethod("join")
            .invoke(server);
    }
}