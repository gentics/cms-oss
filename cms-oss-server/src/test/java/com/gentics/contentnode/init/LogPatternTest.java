package com.gentics.contentnode.init;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.util.List;
import java.util.Map;

import org.apache.logging.log4j.Level;
import org.apache.logging.log4j.core.LogEvent;
import org.apache.logging.log4j.core.LoggerContext;
import org.apache.logging.log4j.core.config.Configuration;
import org.apache.logging.log4j.core.config.ConfigurationSource;
import org.apache.logging.log4j.core.impl.Log4jLogEvent;
import org.apache.logging.log4j.core.layout.PatternLayout;
import org.apache.logging.log4j.message.SimpleMessage;
import org.apache.logging.log4j.util.SortedArrayStringMap;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;

/**
 * Test the log pattern of the bundled logging configuration (<code>nodelog.yml</code>): the trace ID is added
 * when the agent puts the context of a sampled span into the context data, otherwise the output is unchanged.
 */
public class LogPatternTest {
	/**
	 * Pattern of the bundled logging configuration before the trace ID was added
	 */
	public final static String PREVIOUS_PATTERN = "%d [%t] %-5p %c - %m%n";

	/**
	 * Trace ID used in the context data
	 */
	public final static String TRACE_ID = "4bf92f3577b34da6a3ce929d0e0e4736";

	/**
	 * Span ID used in the context data
	 */
	public final static String SPAN_ID = "00f067aa0ba902b7";

	/**
	 * Logger context, which holds the configuration read from the bundled nodelog.yml (independent of log4j2-test.yml)
	 */
	protected LoggerContext context;

	/**
	 * Configuration read from the bundled nodelog.yml
	 */
	protected Configuration config;

	/**
	 * Layout of the STDOUT appender
	 */
	protected PatternLayout layout;

	/**
	 * Layout with the previous pattern
	 */
	protected PatternLayout previous;

	@Before
	public void setup() throws IOException {
		context = new LoggerContext(LogPatternTest.class.getSimpleName());
		ConfigurationSource source = ConfigurationSource.fromResource("nodelog.yml", LogPatternTest.class.getClassLoader());
		assertThat(source).as("Bundled nodelog.yml").isNotNull();
		config = new CustomConfiguration(context, source);
		config.initialize();
		layout = (PatternLayout) config.getAppender("STDOUT").getLayout();
		previous = PatternLayout.newBuilder().withPattern(PREVIOUS_PATTERN).withConfiguration(config).build();
	}

	@After
	public void tearDown() {
		context.stop();
	}

	/**
	 * Test that a log line without context data is identical to the previous pattern
	 */
	@Test
	public void testWithoutTraceId() {
		LogEvent event = event(Map.of());

		assertThat(layout.toSerializable(event)).as("Log line without trace ID").isEqualTo(previous.toSerializable(event))
				.endsWith(" INFO  " + LogPatternTest.class.getName() + " - Published page 42" + System.lineSeparator());
	}

	/**
	 * Test that a log line with the trace context of a sampled span contains the trace ID
	 */
	@Test
	public void testWithTraceIdOfSampledSpan() {
		for (String flags : List.of("01", "03")) {
			LogEvent event = event(Map.of("trace_id", TRACE_ID, "span_id", SPAN_ID, "trace_flags", flags));

			assertThat(layout.toSerializable(event)).as("Log line with the trace ID of a sampled span (trace flags " + flags + ")")
					.isEqualTo(withTraceId(previous.toSerializable(event)));
		}
	}

	/**
	 * Test that a log line with the trace context of a span, which is not sampled, is identical to the previous pattern
	 */
	@Test
	public void testWithTraceIdOfSpanNotSampled() {
		// the agent puts the IDs into the context data also for requests, which the sampler drops
		for (String flags : List.of("00", "02")) {
			LogEvent event = event(Map.of("trace_id", TRACE_ID, "span_id", SPAN_ID, "trace_flags", flags));

			assertThat(layout.toSerializable(event)).as("Log line with the trace ID of a span, which is not sampled (trace flags " + flags + ")")
					.isEqualTo(previous.toSerializable(event));
		}
	}

	/**
	 * Test that a log line with a trace ID, but without trace flags, contains the trace ID
	 */
	@Test
	public void testWithTraceIdWithoutFlags() {
		LogEvent event = event(Map.of("trace_id", TRACE_ID, "span_id", SPAN_ID));

		assertThat(layout.toSerializable(event)).as("Log line with trace ID without trace flags")
				.isEqualTo(withTraceId(previous.toSerializable(event)));
	}

	/**
	 * Insert the trace ID after the logger name of the given log line
	 * @param line log line formatted with the previous pattern
	 * @return expected log line with trace ID
	 */
	protected String withTraceId(String line) {
		String logger = LogPatternTest.class.getName();
		return line.replace(" " + logger + " - ", " " + logger + " trace_id=" + TRACE_ID + " - ");
	}

	/**
	 * Create a log event with the given context data
	 * @param contextData context data
	 * @return log event
	 */
	protected LogEvent event(Map<String, String> contextData) {
		return Log4jLogEvent.newBuilder().setLoggerName(LogPatternTest.class.getName()).setLevel(Level.INFO)
				.setMessage(new SimpleMessage("Published page 42")).setThreadName("main").setTimeMillis(1764230400000L)
				.setContextData(new SortedArrayStringMap(contextData)).build();
	}
}
